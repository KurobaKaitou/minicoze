package executor

import (
	"context"
	"maps"

	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

const (
	StateInputKey  = "input"
	StateNodesKey  = "nodes"
	StateOutputKey = "output"
)

func OutputOf(state map[string]any) map[string]any {
	out, _ := state[StateOutputKey].(map[string]any)
	return out
}

func nodeOutputOf(state map[string]any, nodeID string) map[string]any {
	nodes, _ := state[StateNodesKey].(map[string]any)
	out, _ := nodes[nodeID].(map[string]any)
	if out == nil {
		return map[string]any{}
	}
	return out
}

type nodeExecute func(ctx context.Context, state map[string]any) (map[string]any, error)

func nodeExecuteOf(node *Node, deps Deps, graph *Graph) (nodeExecute, error) {
	switch node.Type {
	case NodeTypeStart:
		return startNodeExecute(node), nil
	case NodeTypeEnd:
		return endNodeExecute(node), nil
	case NodeTypeEcho:
		return echoNodeExecute(node), nil
	case NodeTypeLLM:
		return llmNodeExecute(node, deps, graph)
	case NodeTypeKnowledge:
		return knowledgeNodeExecute(node, deps, graph)
	case NodeTypePlugin:
		return pluginNodeExecute(node, deps, graph)
	case NodeTypeHTTP:
		return httpNodeExecute(node, graph)
	case NodeTypeCode:
		return codeNodeExecute(node, graph)
	default:
		return nil, errorx.New(errno.ErrWorkflowNodeUnknownCode,
			errorx.KV("node", node.ID), errorx.KV("type", string(node.Type)))
	}
}

func builtinNodeExecute(node *Node) (nodeExecute, error) {
	switch node.Type {
	case NodeTypeStart:
		return startNodeExecute(node), nil
	case NodeTypeEnd:
		return endNodeExecute(node), nil
	case NodeTypeEcho:
		return echoNodeExecute(node), nil
	default:
		return nil, errorx.New(errno.ErrWorkflowNodeUnknownCode, errorx.KV("node", node.ID), errorx.KV("type", string(node.Type)))
	}
}

func startNodeExecute(node *Node) nodeExecute {
	declared := parseStartInputs(node.Config)
	return func(ctx context.Context, state map[string]any) (map[string]any, error) {
		raw, _ := state[StateInputKey].(map[string]any)
		inputs := make(map[string]any, len(raw)+len(declared))
		maps.Copy(inputs, raw)
		for _, input := range declared {
			value, exists := inputs[input.Name]
			if exists && !isEmptyValue(value) {
				continue // 传入非空值：原样使用
			}
			if input.Default != nil && !isEmptyValue(input.Default) {
				inputs[input.Name] = input.Default
				continue
			}
			if input.Required {
				return state, configError(node.ID, "missing required input %s", input.Name)
			}
		}
		state[StateInputKey] = inputs
		setNodeOutput(state, node.ID, map[string]any{
			StateInputKey: inputs,
		})
		return state, nil
	}
}

func endNodeExecute(node *Node) nodeExecute {
	return func(ctx context.Context, state map[string]any) (map[string]any, error) {
		nodes, _ := state[StateNodesKey].(map[string]any)
		merged := make(map[string]any, len(nodes))
		for id, out := range nodes {
			if id == node.ID {
				continue
			}
			merged[id] = out
		}
		setNodeOutput(state, node.ID, map[string]any{StateNodesKey: merged})
		state[StateOutputKey] = merged
		return state, nil
	}
}
func echoNodeExecute(node *Node) nodeExecute {
	value := node.Config["value"]
	return func(ctx context.Context, state map[string]any) (map[string]any, error) {
		setNodeOutput(state, node.ID, map[string]any{
			"value": value,
		})
		return state, nil
	}
}

func conditionNodeExecute(nodeID string, branches []Branch, elseTarget string) nodeExecute {
	return func(ctx context.Context, state map[string]any) (map[string]any, error) {
		idx, err := EvalBranches(branches, state)
		if err != nil {
			return state, err
		}
		target := elseTarget
		if idx >= 0 {
			target = branches[idx].Target
		}
		if rs := runStateFrom(ctx); rs != nil {
			rs.setDecision(nodeID, target)
		}
		setNodeOutput(state, nodeID, map[string]any{
			"branch": target,
		})
		return state, nil
	}
}

func setNodeOutput(state map[string]any, nodeID string, out map[string]any) {
	nodes, ok := state[StateNodesKey].(map[string]any)
	if !ok {
		nodes = make(map[string]any)
		state[StateNodesKey] = nodes
	}
	nodes[nodeID] = out
}
