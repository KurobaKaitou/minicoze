package executor

import "context"

type NodeType string

const (
	NodeTypeStart     NodeType = "start"
	NodeTypeEnd       NodeType = "end"
	NodeTypeEcho      NodeType = "echo"
	NodeTypeCondition NodeType = "condition"
	NodeTypeLLM       NodeType = "llm"
	NodeTypeKnowledge NodeType = "knowledge"
	NodeTypePlugin    NodeType = "plugin"
	NodeTypeHTTP      NodeType = "http"
	NodeTypeCode      NodeType = "code"
)

func (t NodeType) validate() bool {
	switch t {
	case NodeTypeStart, NodeTypeEnd, NodeTypeEcho, NodeTypeCondition, NodeTypeLLM, NodeTypeKnowledge, NodeTypePlugin, NodeTypeHTTP, NodeTypeCode:
		return true
	default:
		return false
	}
}

type Graph struct {
	Nodes []*Node `json:"nodes"`
	Edges []*Edge `json:"edges"`
}

type Node struct {
	ID     string         `json:"id"`
	Type   NodeType       `json:"type"`
	Config map[string]any `json:"config,omitempty"`
}

type Edge struct {
	Source    string `json:"source"`
	Target    string `json:"target"`
	Condition string `json:"condition,omitempty"`
}

type ConditionConfig struct {
	Branches []Branch `json:"branches,omitempty"`
	Expr     string   `json:"expr,omitempty"`
}

type Branch struct {
	Group      string      `json:"group,omitempty"`
	Conditions []Condition `json:"conditions"`
	Target     string      `json:"target"`
}

type Condition struct {
	Left  string `json:"left"`
	Op    string `json:"op"`
	Right any    `json:"right"`
}

type Executor interface {
	Compile(ctx context.Context, canvas *Graph) (Runnable, error)
}

type Runnable interface {
	Run(ctx context.Context, input map[string]any, sink NodeSink) (map[string]any, error)
}

type NodeSink interface {
	NodeStart(nodeID string, nodeType string, seq int, input map[string]any)
	NodeInput(nodeID string, seq int, input map[string]any)
	NodeSegment(nodeID string, seq int, segments []Segment)
	NodeEnd(nodeID string, nodeType string, seq int, status NodeStatus, output map[string]any, err error)
}

type NodeStatus string

const (
	NodeStatusSuccess NodeStatus = "success"
	NodeStatusFailure NodeStatus = "failure"
	NodeStatusSkipped NodeStatus = "skipped"
)
