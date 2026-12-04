package executor

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/strs"
)

var ErrToolAmbiguous = errors.New("plugin has multiple tools, specify tool_id or tool_name")

func pluginNodeExecute(node *Node, deps Deps, graph *Graph) (nodeExecute, error) {
	config, err := parsePluginConfig(node)
	if err != nil {
		return nil, err
	}
	if deps.Tools == nil {
		return nil, configError(node.ID, "plugin node is not enabled: tools is not injected")
	}
	return func(ctx context.Context, state map[string]any) (map[string]any, nodeMeta, error) {
		params, warnings := ResolveTemplate(graph, node.ID, config.Params, state)
		argsJSON, err := normalize(params)

		input := map[string]any{
			"plugin_id": config.PluginID,
			"params":    strs.Truncate(argsJSON, maxDebugText),
		}
		if config.ToolID > 0 {
			input["tool_id"] = config.ToolID
		}
		if config.ToolName != "" {
			input["tool_name"] = config.ToolName
		}
		if argsJSON != "" {
			input["args"] = argsJSON
		}
		if err != nil {
			return state, nodeMeta{Input: input}, configError(node.ID, "plugin node params is not a JSON object: %v", err)
		}
		result, err := deps.Tools.Invoke(ctx, config.PluginID, config.ToolID, config.ToolName, argsJSON)
		if err != nil {
			if errors.Is(err, ErrToolAmbiguous) {
				return state, nodeMeta{
					Input: input,
				}, configError(node.ID, "plugin node is ambiguous: %v", err)
			}
			return state, nodeMeta{Input: input}, runtimeError(node.ID, "invoke plugin tool", err)
		}
		out := map[string]any{
			"result":  result.Text,
			"status":  result.Status,
			"cost_ms": result.CostMS,
		}
		mergeWarnings(out, warnings)
		setNodeOutput(state, node.ID, out)
		return state, nodeMeta{Input: input}, nil
	}, nil
}

func normalize(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "{}", nil
	}
	var args map[string]any
	if err := json.Unmarshal([]byte(trimmed), &args); err != nil {
		return "", err
	}
	if args == nil {
		return "{}", nil
	}
	encoded, err := json.Marshal(args)
	if err != nil {
		return "", err
	}
	return string(encoded), nil
}
