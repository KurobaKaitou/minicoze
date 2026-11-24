package executor

import (
	"regexp"
	"slices"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/pkg/conv"
)

var templateVarRe = regexp.MustCompile(`\{\{\s*([^{}\s][^{}]*?)\s*\}\}`)

func Outputs(node *Node) []string {
	if node == nil {
		return nil
	}
	switch node.Type {
	case NodeTypeStart:
		names := []string{StateInputKey}
		for _, in := range parseStartInputs(node.Config) {
			names = append(names, in.Name)
		}
		return names
	case NodeTypeLLM:
		return []string{"answer"}
	case NodeTypeKnowledge:
		return []string{"chunks"}
	case NodeTypePlugin:
		return []string{"result"}
	case NodeTypeHTTP:
		return []string{"body", "status"}
	case NodeTypeCode:
		return []string{"result"}
	case NodeTypeEcho:
		return []string{"value"}
	case NodeTypeCondition:
		return []string{"branch"}
	case NodeTypeVariableAssign:
		items, err := parseVariableAssignConfig(node)
		if err != nil {
			return nil
		}
		names := make([]string, 0, len(items))
		for _, item := range items {
			names = append(names, item.Name)
		}
		return names
	case NodeTypeVariableAgg:
		groups, err := parseVariableAggConfig(node)
		if err != nil {
			return nil
		}
		keys := make([]string, 0, len(groups))
		for _, group := range groups {
			keys = append(keys, group.Key)
		}
		return keys
	default:
		return nil
	}
}

func ValidateTemplate(graph *Graph, nodeID, field, text string) error {
	if !strings.Contains(text, "{{") {
		return nil
	}
	for _, match := range templateVarRe.FindAllStringSubmatch(text, -1) {
		token := strings.TrimSpace(match[1])
		if token == "" {
			continue
		}
		if _, _, ok := resolveVar(graph, nodeID, token); !ok {
			return configError(nodeID, "%s references unknown variable {{%s}}", field, token)
		}
	}
	return nil
}

func ResolveTemplate(graph *Graph, nodeID, text string, state map[string]any) (string, []string) {
	if !strings.Contains(text, "{{") {
		return text, nil
	}
	matches := templateVarRe.FindAllStringSubmatchIndex(text, -1)
	if len(matches) == 0 {
		return text, nil
	}
	var (
		b        strings.Builder
		warnings []string
		last     int
	)
	for _, match := range matches {
		b.WriteString(text[last:match[0]])
		last = match[1]
		token := strings.TrimSpace(text[match[2]:match[3]])
		src, field, ok := resolveVar(graph, nodeID, token)
		if !ok {
			warnings = appendWarnings(warnings, "variable "+token+" unresolved")
			continue
		}
		value, found := lookupVar(graph, state, src, field)
		if !found {
			warnings = appendWarnings(warnings, "variable "+token+" unresolved")
			continue
		}
		b.WriteString(conv.StringifyValue(value))
	}
	b.WriteString(text[last:])
	return b.String(), warnings
}

func resolveVar(graph *Graph, nodeID, token string) (string, string, bool) {
	if graph == nil {
		return "", "", false
	}
	startID := ""
	for _, node := range graph.Nodes {
		if node != nil && node.Type == NodeTypeStart {
			startID = node.ID
			break
		}
	}
	if token == StateInputKey {
		if startID == "" {
			return "", "", false
		}
		return startID, StateInputKey, true
	}

	if rest, ok := strings.CutPrefix(token, StateInputKey+"."); ok {
		if startID == "" || !containsString(Outputs(nodeByID(graph, startID)), rest) {
			return "", "", false
		}
		return startID, rest, true
	}

	if idx := strings.Index(token, "."); idx > 0 {
		src, field := token[:idx], token[idx+1:]
		if !containsString(upstreamOrder(graph, nodeID), src) {
			return "", "", false
		}
		if !containsString(Outputs(nodeByID(graph, src)), field) {
			return "", "", false
		}
		return src, field, true
	}
	for _, src := range upstreamOrder(graph, nodeID) {
		if containsString(Outputs(nodeByID(graph, src)), token) {
			return src, token, true
		}
	}
	return "", "", false
}

func upstreamOrder(graph *Graph, nodeID string) []string {
	parents := make(map[string][]string, len(graph.Edges))
	for _, edge := range graph.Edges {
		if edge != nil {
			parents[edge.Target] = append(parents[edge.Target], edge.Source)
		}
	}
	visited := make(map[string]bool, len(graph.Nodes))
	queue := append([]string(nil), parents[nodeID]...)
	out := make([]string, 0, len(queue))
	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		if visited[cur] {
			continue
		}
		visited[cur] = true
		out = append(out, cur)
		queue = append(queue, parents[cur]...)
	}
	return out
}

func lookupVar(graph *Graph, state map[string]any, srcNode, field string) (any, bool) {
	nodes, _ := state[StateNodesKey].(map[string]any)
	out, _ := nodes[srcNode].(map[string]any)
	if out == nil {
		return nil, false
	}
	if field == StateInputKey {
		value, ok := out[StateInputKey]
		return value, ok
	}

	if node := nodeByID(graph, srcNode); node != nil && node.Type == NodeTypeStart {
		inputs, _ := out[StateInputKey].(map[string]any)
		if inputs == nil {
			return nil, false
		}
		value, ok := inputs[field]
		return value, ok
	}

	value, ok := out[field]
	return value, ok
}

func appendWarnings(warnings []string, message string) []string {
	if slices.Contains(warnings, message) {
		return warnings
	}
	return append(warnings, message)
}

func mergeWarnings(out map[string]any, warnings []string) {
	if len(warnings) == 0 {
		return
	}
	merged := warnings
	if existing, ok := out["warnings"].([]string); ok {
		for _, item := range existing {
			merged = appendWarnings(merged, item)
		}
	}
	out["warnings"] = merged
}

func containsString(list []string, target string) bool {
	return slices.Contains(list, target)
}

func nodeByID(graph *Graph, nodeID string) *Node {
	if graph == nil {
		return nil
	}
	for _, node := range graph.Nodes {
		if node != nil && node.ID == nodeID {
			return node
		}
	}
	return nil
}
