package executor

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/strs"
)

var variableNameRe = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,63}$`)

type assignItem struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type aggGroup struct {
	Key    string   `json:"key"`
	Values []string `json:"values"`
}

func variableAssignNodeExecute(node *Node, graph *Graph) (nodeExecute, error) {
	items, err := parseVariableAssignConfig(node)
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, state map[string]any) (map[string]any, nodeMeta, error) {
		out := make(map[string]any, len(items)+1)
		resolved := make(map[string]any, len(items))
		var warnings []string
		for _, item := range items {
			value, warns := ResolveTemplate(graph, node.ID, item.Value, state)
			warnings = append(warnings, warns...)
			out[item.Name] = value
			resolved[item.Name] = strs.Truncate(value, maxDebugText)
		}
		mergeWarnings(out, warnings)
		setNodeOutput(state, node.ID, out)
		return state, nodeMeta{Input: map[string]any{"resolved": resolved}}, nil
	}, nil
}

func variableAggNodeExecute(node *Node, graph *Graph) (nodeExecute, error) {
	groups, err := parseVariableAggConfig(node)
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, state map[string]any) (map[string]any, nodeMeta, error) {
		out := make(map[string]any, len(groups)+1)
		picked := make(map[string]any, len(groups))
		var warnings []string
		for _, group := range groups {
			value := ""
			for _, candidate := range group.Values {
				resolvedValue, warns := ResolveTemplate(graph, node.ID, candidate, state)
				warnings = append(warnings, warns...)
				if strings.TrimSpace(resolvedValue) != "" {
					value = resolvedValue
					break
				}
			}
			out[group.Key] = value
			picked[group.Key] = strs.Truncate(value, maxDebugText)
		}
		mergeWarnings(out, warnings)
		setNodeOutput(state, node.ID, out)
		return state, nodeMeta{Input: map[string]any{"picked": picked}}, nil
	}, nil
}

func parseVariableAssignConfig(node *Node) ([]assignItem, error) {
	items, err := decodeConfigList[assignItem](node, "assignments")
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, configError(node.ID, "variable-assign node has empty assignments")
	}
	seen := make(map[string]bool, len(items))
	for i := range items {
		items[i].Name = strings.TrimSpace(items[i].Name)
		if err := validateVariableName(node, items[i].Name); err != nil {
			return nil, err
		}
		if seen[items[i].Name] {
			return nil, configError(node.ID, "duplicate variable name %q", items[i].Name)
		}
		seen[items[i].Name] = true
	}
	return items, nil
}

func parseVariableAggConfig(node *Node) ([]aggGroup, error) {
	groups, err := decodeConfigList[aggGroup](node, "groups")
	if err != nil {
		return nil, err
	}
	if len(groups) == 0 {
		return nil, configError(node.ID, "variable-agg node has empty groups")
	}
	seen := make(map[string]bool, len(groups))
	for i := range groups {
		groups[i].Key = strings.TrimSpace(groups[i].Key)
		if err := validateVariableName(node, groups[i].Key); err != nil {
			return nil, err
		}
		if seen[groups[i].Key] {
			return nil, configError(node.ID, "duplicate group key %q", groups[i].Key)
		}
		seen[groups[i].Key] = true
		if len(groups[i].Values) == 0 {
			return nil, configError(node.ID, "group %q has no candidate value", groups[i].Key)
		}
	}
	return groups, nil
}

func validateVariableName(node *Node, name string) error {
	if !variableNameRe.MatchString(name) {
		return configError(node.ID, "invalid variable name %q: letters, digits and underscore only", name)
	}
	if name == "warnings" {
		return configError(node.ID, "variable name %q is reserved", name)
	}
	return nil
}

func decodeConfigList[T any](node *Node, key string) ([]T, error) {
	raw, has := node.Config[key]
	if !has {
		return nil, configError(node.ID, "%s node needs %s", node.Type, key)
	}
	encoded, err := json.Marshal(raw)
	if err != nil {
		return nil, configError(node.ID, "%s is not serializable", key)
	}
	var out []T
	if err = json.Unmarshal(encoded, &out); err != nil {
		return nil, configError(node.ID, "%s is malformed: %v", key, err)
	}
	return out, nil
}
