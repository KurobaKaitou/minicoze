package executor

import (
	"context"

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

type nodeExecute func(ctx context.Context, state map[string]any) (map[string]any, error)

func builtinNodeExecute(node *Node) (nodeExecute, error) {
	switch node.Type {
	case NodeTypeStart:
		return startNodeExecute(node.ID), nil
	case NodeTypeEnd:
		return endNodeExecute(node.ID), nil
	case NodeTypeEcho:
		return echoNodeExecute(node), nil
	default:
		return nil, errorx.New(errno.ErrWorkflowNodeUnknownCode, errorx.KV("node", node.ID), errorx.KV("type", string(node.Type)))
	}
}

func startNodeExecute(nodeID string) nodeExecute {
	return func(ctx context.Context, state map[string]any) (map[string]any, error) {
		setNodeOutput(state, nodeID, map[string]any{
			StateInputKey: state[StateInputKey],
		})
		return state, nil
	}
}

func endNodeExecute(nodeID string) nodeExecute {
	return func(ctx context.Context, state map[string]any) (map[string]any, error) {
		nodes, _ := state[StateNodesKey].(map[string]any)
		merged := make(map[string]any, len(nodes))
		for id, out := range nodes {
			if id == nodeID {
				continue
			}
			merged[id] = out
		}
		setNodeOutput(state, nodeID, map[string]any{StateNodesKey: merged})
		state[StateOutputKey] = merged
		return state, nil
	}
}
func echoNodeExecute(node *Node) nodeExecute {
	value := node.Config["value"]
	return func(ctx context.Context, state map[string]any) (map[string]any, error) {
		setNodeOutput(state, node.ID, map[string]any{
			"value": value,
			"input": state[StateInputKey],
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
