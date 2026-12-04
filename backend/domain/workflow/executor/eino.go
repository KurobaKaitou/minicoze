package executor

import (
	"context"
	"fmt"
	"maps"
	"sync"

	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/cloudwego/eino/compose"
)

var _ Executor = (*einoExecutor)(nil)

func NewEinoExecutor(deps Deps) Executor {
	return &einoExecutor{
		deps: deps,
	}
}

type einoExecutor struct {
	deps Deps
}

func graphKey(nodeID string) string { return "n:" + nodeID }

func (e *einoExecutor) Compile(ctx context.Context, canvas *Graph) (Runnable, error) {
	if canvas == nil {
		return nil, invalidParams("canvas is nil")
	}
	if err := canvas.validate(); err != nil {
		return nil, err
	}
	nodeMap := indexNodes(canvas)
	adj := buildAdj(canvas)
	order, ok := topoOrder(canvas.Nodes, adj, inDegreeOf(canvas))
	if !ok {
		return nil, errorx.New(errno.ErrWorkflowCanvasCycleCode)
	}

	seqOf := make(map[string]int, len(order))
	nodeTypes := make(map[string]NodeType, len(order))
	for i, id := range order {
		seqOf[id] = i
		nodeTypes[id] = nodeMap[id].Type
	}

	graph := compose.NewGraph[map[string]any, map[string]any]()

	// normal node
	for _, node := range canvas.Nodes {
		var execute nodeExecute
		if node.Type == NodeTypeCondition {
			branches, elseTarget, configErr := parseConditionConfig(node, adj[node.ID])
			if configErr != nil {
				return nil, configErr
			}
			execute = conditionNodeExecute(node.ID, branches, elseTarget)
		} else {
			nodeExecutor, err := nodeExecuteOf(node, e.deps, canvas)
			if err != nil {
				return nil, err
			}
			execute = nodeExecutor
		}
		wrapped := wrapNode(node, seqOf[node.ID], execute)
		if addErr := graph.AddLambdaNode(graphKey(node.ID), toLambda(wrapped)); addErr != nil {
			return nil, invalidParams(fmt.Sprintf("add nodes %s: %v", node.ID, addErr))
		}
	}

	// normal edge
	for _, edge := range canvas.Edges {
		if edge == nil {
			continue
		}
		if node, exists := nodeMap[edge.Source]; !exists || node.Type == NodeTypeCondition {
			continue
		}
		if addErr := graph.AddEdge(graphKey(edge.Source), graphKey(edge.Target)); addErr != nil {
			return nil, invalidParams(fmt.Sprintf("add edge %s to %s: %v", edge.Source, edge.Target, addErr))
		}
	}

	// condition branch
	for _, node := range canvas.Nodes {
		if node.Type != NodeTypeCondition {
			continue
		}
		nodeID := node.ID
		endNodes := make(map[string]bool, len(adj[nodeID]))
		for _, target := range adj[nodeID] {
			endNodes[graphKey(target)] = true
		}
		branch := compose.NewGraphBranch(func(ctx context.Context, state map[string]any) (string, error) {
			rs := runStateFrom(ctx)
			if rs == nil {
				return "", fmt.Errorf("condition %s: run state missing", nodeID)
			}
			target, decided := rs.decision(nodeID)
			if !decided {
				return "", fmt.Errorf("condition %s: decision not made", nodeID)
			}
			return graphKey(target), nil
		}, endNodes)
		if addErr := graph.AddBranch(graphKey(nodeID), branch); addErr != nil {
			return nil, invalidParams(fmt.Sprintf("add branch %s: %v", nodeID, addErr))
		}
	}

	// start / end
	for _, node := range canvas.Nodes {
		switch node.Type {
		case NodeTypeStart:
			if addErr := graph.AddEdge(compose.START, graphKey(node.ID)); addErr != nil {
				return nil, invalidParams(fmt.Sprintf("wire start: %v", addErr))
			}
		case NodeTypeEnd:
			if addErr := graph.AddEdge(graphKey(node.ID), compose.END); addErr != nil {
				return nil, invalidParams(fmt.Sprintf("wire end: %v", addErr))
			}
		}
	}

	compiled, compileErr := graph.Compile(ctx)
	if compileErr != nil {
		return nil, invalidParams(fmt.Sprintf("compile graph: %v", compileErr))
	}
	return &einoRunnable{graph: compiled, order: order, seqOf: seqOf, nodeTypes: nodeTypes}, nil
}

type runStateKey struct{}

type runState struct {
	sink      NodeSink
	executed  map[string]bool
	decisions map[string]string

	mu sync.Mutex
}

type nodeRunner func(ctx context.Context, state map[string]any) (map[string]any, error)

func toLambda(runner nodeRunner) *compose.Lambda {
	return compose.InvokableLambda(func(ctx context.Context, input map[string]any) (output map[string]any, err error) {
		return runner(ctx, input)
	})
}

func withRunState(ctx context.Context, rs *runState) context.Context {
	return context.WithValue(ctx, runStateKey{}, rs)
}

func runStateFrom(ctx context.Context) *runState {
	if ctx == nil {
		return nil
	}
	rs, _ := ctx.Value(runStateKey{}).(*runState)
	return rs
}

func (rs *runState) markExecuted(nodeID string) {
	rs.mu.Lock()
	rs.executed[nodeID] = true
	rs.mu.Unlock()
}

func (rs *runState) wasExecuted(nodeID string) bool {
	rs.mu.Lock()
	defer rs.mu.Unlock()
	return rs.executed[nodeID]
}

func (rs *runState) setDecision(nodeID, target string) {
	rs.mu.Lock()
	rs.decisions[nodeID] = target
	rs.mu.Unlock()
}

func (rs *runState) decision(nodeID string) (string, bool) {
	rs.mu.Lock()
	defer rs.mu.Unlock()
	target, ok := rs.decisions[nodeID]
	return target, ok
}

// wrapNode
func wrapNode(node *Node, seq int, execute nodeExecute) nodeRunner {
	return func(ctx context.Context, in map[string]any) (map[string]any, error) {
		rs := runStateFrom(ctx)
		if rs == nil {
			out, _, err := execute(ctx, in)
			return out, err
		}
		rs.markExecuted(node.ID)
		sink := rs.sink
		if sink != nil {
			sink.NodeStart(node.ID, string(node.Type), seq, map[string]any{"config": node.Config})
		}
		out, meta, err := execute(WithDeltaEmitter(ctx, func(delta string) {
			if sink == nil || delta == "" {
				return
			}
			sink.NodeDelta(node.ID, seq, delta)
		}), in)
		if sink != nil {
			if len(meta.Segments) > 0 {
				sink.NodeSegment(node.ID, seq, meta.Segments)
			}
			if len(meta.Input) > 0 {
				sink.NodeInput(node.ID, seq, map[string]any{
					"config":   node.Config,
					"resolved": meta.Input,
				})
			}
			if err != nil {
				sink.NodeEnd(node.ID, string(node.Type), seq, NodeStatusFailure, nil, err)
			} else {
				sink.NodeEnd(node.ID, string(node.Type), seq, NodeStatusSuccess, nodeOutputOf(out, node.ID), nil)
			}
		}
		return out, err
	}
}

func cloneState(st map[string]any) map[string]any {
	if st == nil {
		return map[string]any{}
	}
	out := make(map[string]any, len(st))
	maps.Copy(out, st)
	return out
}

// Runnable
type einoRunnable struct {
	graph     compose.Runnable[map[string]any, map[string]any]
	order     []string
	seqOf     map[string]int
	nodeTypes map[string]NodeType
}

func (r *einoRunnable) Run(ctx context.Context, input map[string]any, sink NodeSink) (map[string]any, error) {
	rs := &runState{
		sink:      sink,
		executed:  make(map[string]bool, len(r.order)),
		decisions: make(map[string]string),
	}
	state := map[string]any{
		StateInputKey: cloneState(input),
		StateNodesKey: map[string]any{},
	}

	out, err := r.graph.Invoke(withRunState(ctx, rs), state)
	r.emitSkipped(rs)
	if err != nil {
		return nil, err
	}
	if out == nil {
		out = state
	}
	return out, nil
}

func (r *einoRunnable) emitSkipped(rs *runState) {
	if rs.sink == nil {
		return
	}
	for _, nodeID := range r.order {
		if rs.wasExecuted(nodeID) {
			continue
		}
		rs.sink.NodeEnd(nodeID, string(r.nodeTypes[nodeID]), r.seqOf[nodeID], NodeStatusSkipped, nil, nil)
	}
}
