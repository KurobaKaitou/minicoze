package executor

import (
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

const (
	MaxCanvasBytes = 2 << 20 // 2MB
	maxNodes       = 200
	maxEdges       = 500
)

func ParseCanvas(schemaJSON string) (*Graph, error) {
	schemaJSON = strings.TrimSpace(schemaJSON)
	if schemaJSON == "" {
		return nil, errorx.New(errno.ErrWorkflowEmptyCanvasCode)
	}
	if len(schemaJSON) > MaxCanvasBytes {
		return nil, invalidParams("canvas json too large")
	}
	var canvas Graph
	if err := json.Unmarshal([]byte(schemaJSON), &canvas); err != nil {
		return nil, invalidParams("canvas json: " + err.Error())
	}
	if err := canvas.validate(); err != nil {
		return nil, err
	}
	return &canvas, nil
}

func (c *Graph) validate() error {
	if len(c.Nodes) == 0 {
		return invalidParams("canvas has no nodes")
	}
	if len(c.Nodes) > maxNodes || len(c.Edges) > maxEdges {
		return invalidParams(fmt.Sprintf("canvas too large: %d nodes / %d edges", len(c.Nodes), len(c.Edges)))
	}
	nodeMap := indexNodes(c)
	if len(nodeMap) != len(c.Nodes) {
		return invalidParams("duplicate node id")
	}
	starts, ends := 0, 0
	for _, node := range c.Nodes {
		if strings.TrimSpace(node.ID) == "" {
			return invalidParams("node id is empty")
		}
		if !node.Type.validate() {
			return errorx.New(errno.ErrWorkflowNodeUnknownCode, errorx.KV("node", node.ID), errorx.KV("type", string(node.Type)))
		}
		switch node.Type {
		case NodeTypeStart:
			starts++
		case NodeTypeEnd:
			ends++
		}
	}
	if starts != 1 {
		return invalidParams(fmt.Sprintf("canvas must have exactly one start node, got %d", starts))
	}
	if ends == 0 {
		return invalidParams("canvas must have at least one end node")
	}

	outDegree := make(map[string]int, len(c.Nodes))
	pairs := make(map[string]bool, len(c.Edges))
	for _, edge := range c.Edges {
		if edge == nil {
			continue
		}
		if _, ok := nodeMap[edge.Source]; !ok {
			return invalidParams("edge source not found: " + edge.Source)
		}
		if _, ok := nodeMap[edge.Target]; !ok {
			return invalidParams("edge target not found: " + edge.Target)
		}
		if nodeMap[edge.Source].Type != NodeTypeCondition {
			outDegree[edge.Source]++
		}
		if nodeMap[edge.Source] == nodeMap[edge.Target] {
			return invalidParams("self loop on node: " + edge.Source)
		}
		key := edge.Source + "->" + edge.Target
		if pairs[key] {
			return invalidParams("duplicate edge: " + key)
		}
		pairs[key] = true
	}

	for id, n := range outDegree {
		if n > 1 {
			return errorx.New(errno.ErrWorkflowInvalidCanvasCode, errorx.KVf("msg", "node %s has %d outgoing edges; only condition nodes can branch", id, n))
		}
	}

	adj := buildAdj(c)
	if _, ok := topoOrder(c.Nodes, adj, inDegreeOf(c)); !ok {
		return errorx.New(errno.ErrWorkflowCanvasCycleCode)
	}

	// condition config must be resolved (user input whether correct)
	for _, node := range c.Nodes {
		if node.Type != NodeTypeCondition {
			continue
		}
		if _, _, err := parseConditionConfig(node, adj[node.ID]); err != nil {
			return err
		}
	}
	if err := c.validateNodeConfigs(); err != nil {
		return err
	}
	return nil
}

func parseConditionConfig(node *Node, outTargets []string) ([]Branch, string, error) {
	if expr, _ := node.Config["expr"].(string); strings.TrimSpace(expr) != "" {
		return nil, "", invalidParams("condition expr is not supported yet, use structured branches: " + node.ID)
	}
	raw, has := node.Config["branches"]
	if !has {
		return nil, "", invalidParams("condition node has no branches: " + node.ID)
	}
	encoded, err := json.Marshal(raw)
	if err != nil {
		return nil, "", invalidParams("condition branches not serializable: " + node.ID)
	}
	var branches []Branch
	if err = json.Unmarshal(encoded, &branches); err != nil {
		return nil, "", invalidParams("condition branches malformed: " + node.ID)
	}
	if len(branches) == 0 {
		return nil, "", invalidParams("condition node has empty branches: " + node.ID)
	}

	allowed := make(map[string]bool, len(outTargets))
	for _, target := range outTargets {
		allowed[target] = true
	}
	chosen := make(map[string]bool, len(branches))
	for _, branch := range branches {
		if strings.TrimSpace(branch.Target) == "" {
			return nil, "", invalidParams("condition branch target is empty: " + node.ID)
		}
		if !allowed[branch.Target] {
			return nil, "", invalidParams("condition branch target is not outbound edge: " + branch.Target)
		}
		if chosen[branch.Target] {
			return nil, "", invalidParams("duplicate condition branch target: " + branch.Target)
		}
		chosen[branch.Target] = true
		for _, condition := range branch.Conditions {
			if !isValidOperator(condition.Op) {
				return nil, "", invalidParams("invalid condition operator: " + condition.Op)
			}
		}
	}
	var rest []string
	for _, target := range outTargets {
		if !chosen[target] {
			rest = append(rest, target)
		}
	}
	if len(rest) != 1 {
		return nil, "", invalidParams(fmt.Sprintf("condition node %s needs exactly one else target, got %d", node.ID, len(rest)))
	}
	return branches, rest[0], nil
}

func isValidOperator(op string) bool {
	switch strings.ToLower(strings.TrimSpace(op)) {
	case "eq", "ne", "gt", "gte", "lt", "lte", "exists", "empty":
		return true
	default:
		return false
	}
}

func indexNodes(c *Graph) map[string]*Node {
	out := make(map[string]*Node, len(c.Nodes))
	for _, n := range c.Nodes {
		if n != nil {
			out[n.ID] = n
		}
	}
	return out
}

func buildAdj(canvas *Graph) map[string][]string {
	out := make(map[string][]string, len(canvas.Nodes))
	for _, edge := range canvas.Edges {
		if edge == nil {
			continue
		}
		out[edge.Source] = append(out[edge.Source], edge.Target)
	}
	return out
}

func inDegreeOf(canvas *Graph) map[string]int {
	out := make(map[string]int, len(canvas.Nodes))
	for _, edge := range canvas.Edges {
		if edge != nil {
			out[edge.Target]++
		}
	}
	return out
}

func invalidParams(msg string) error {
	return errorx.New(errno.ErrWorkflowInvalidCanvasCode, errorx.KV("msg", msg))
}

// topoOrder Kahn 拓扑排序
func topoOrder(nodes []*Node, adj map[string][]string, inDegree map[string]int) ([]string, bool) {
	deg := make(map[string]int, len(nodes))
	for _, node := range nodes {
		if node != nil {
			deg[node.ID] = inDegree[node.ID]
		}
	}
	var queue []string
	for _, node := range nodes {
		if node != nil && deg[node.ID] == 0 {
			queue = append(queue, node.ID)
		}
	}
	sort.Strings(queue)

	order := make([]string, 0, len(nodes))
	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		order = append(order, cur)
		next := append([]string(nil), adj[cur]...)
		sort.Strings(next)
		for _, target := range next {
			deg[target]--
			if deg[target] == 0 {
				queue = append(queue, target)
			}
		}
	}
	if len(order) != len(nodes) {
		return nil, false
	}
	return order, true
}

func EvalBranches(branches []Branch, st map[string]any) (int, error) {
	for i := range branches {
		ok, err := evalGroup(branches[i].Conditions, branches[i].Group, st)
		if err != nil {
			return -1, err
		}
		if ok {
			return i, nil
		}
	}
	return -1, nil
}

func evalGroup(conditions []Condition, group string, st map[string]any) (bool, error) {
	if len(conditions) == 0 {
		return true, nil // 空条件 = 恒真
	}
	isOr := strings.EqualFold(strings.TrimSpace(group), "or")
	for _, cond := range conditions {
		ok, err := evalOne(cond, st)
		if err != nil {
			return false, err
		}
		if isOr && ok {
			return true, nil
		}
		if !isOr && !ok {
			return false, nil
		}
	}
	return !isOr, nil
}

func evalOne(cond Condition, st map[string]any) (bool, error) {
	left, found := resolvePath(st, cond.Left)
	op := strings.ToLower(strings.TrimSpace(cond.Op))
	switch op {
	case "exists":
		return found, nil
	case "empty":
		return !found || isEmptyValue(left), nil
	case "eq", "ne", "gt", "gte", "lt", "lte":
	default:
		return false, invalidParams("unknown condition operator: " + cond.Op)
	}
	if !found {
		return false, nil // 路径不存在：除 exists/empty 外一律不命中
	}
	switch op {
	case "eq":
		return equalValue(left, cond.Right), nil
	case "ne":
		return !equalValue(left, cond.Right), nil
	}
	l, lok := toFloat(left)
	r, rok := toFloat(cond.Right)
	if !lok || !rok {
		return false, nil
	}
	switch op {
	case "gt":
		return l > r, nil
	case "gte":
		return l >= r, nil
	case "lt":
		return l < r, nil
	default:
		return l <= r, nil
	}
}

func resolvePath(st map[string]any, path string) (any, bool) {
	path = strings.TrimSpace(path)
	if path == "" {
		return nil, false
	}
	var cur any = st
	for seg := range strings.SplitSeq(path, ".") {
		m, ok := cur.(map[string]any)
		if !ok {
			return nil, false
		}
		cur, ok = m[seg]
		if !ok {
			return nil, false
		}
	}
	return cur, true
}

func equalValue(a, b any) bool {
	if lf, ok := toFloat(a); ok {
		if rf, ok2 := toFloat(b); ok2 {
			return lf == rf
		}
	}
	return fmt.Sprint(a) == fmt.Sprint(b)
}

func toFloat(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case float32:
		return float64(n), true
	case int:
		return float64(n), true
	case int32:
		return float64(n), true
	case int64:
		return float64(n), true
	case json.Number:
		f, err := n.Float64()
		return f, err == nil
	case string:
		f, err := strconv.ParseFloat(n, 64)
		return f, err == nil
	default:
		return 0, false
	}
}

func isEmptyValue(v any) bool {
	switch n := v.(type) {
	case nil:
		return true
	case string:
		return strings.TrimSpace(n) == ""
	case []any:
		return len(n) == 0
	case map[string]any:
		return len(n) == 0
	default:
		return false
	}
}
