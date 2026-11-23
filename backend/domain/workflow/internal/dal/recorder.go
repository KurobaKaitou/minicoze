package dal

import (
	"context"
	"encoding/json"
	"sync"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
	"github.com/KurobaKaitou/minicoze/backend/pkg/conv"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
)

type Recorder struct {
	nodeExecDao *NodeExecutionDAO
	tracer      executor.SpanTracer
	ctx         context.Context

	executionID     int64
	rootExecutionID int64
	workflowID      int64
	spaceID         int64

	nodeConfigs map[string]map[string]any
	events      executor.EventSink

	startedAt sync.Map
	spanIDs   sync.Map
	segments  sync.Map
}

var _ executor.NodeSink = (*Recorder)(nil)

func (dao *NodeExecutionDAO) NewRecorder(ctx context.Context, execution *entity.Execution, tracer executor.SpanTracer, nodeConfigs map[string]map[string]any, events executor.EventSink) executor.NodeSink {
	return &Recorder{
		nodeExecDao:     dao,
		tracer:          tracer,
		ctx:             context.WithoutCancel(ctx),
		executionID:     execution.ID,
		rootExecutionID: execution.RootExecutionID,
		workflowID:      execution.WorkflowID,
		spaceID:         execution.SpaceID,
		nodeConfigs:     nodeConfigs,
		events:          events,
	}
}

func (r *Recorder) NodeStart(nodeID string, nodeType string, seq int, input map[string]any) {
	now := time.Now().UnixMilli()
	r.startedAt.Store(seq, now)
	r.upsert(&entity.NodeExecution{
		ExecutionID:     r.executionID,
		RootExecutionID: r.rootExecutionID,
		WorkflowID:      r.workflowID,
		NodeID:          nodeID,
		NodeType:        nodeType,
		Seq:             int32(seq),
		Status:          entity.NodeExecRunning,
		Input:           input,
		StartedAt:       now,
	})

	if r.tracer == nil {
		return
	}

	spanID, err := r.tracer.Start(r.ctx, r.executionID, r.spaceID, nodeID, now)
	if err != nil {
		logs.CtxErrorf(r.ctx, "[workflow] start node span %s#%d failed: %v", nodeID, seq, err)
		return
	}
	r.spanIDs.Store(seq, spanID)
}

func (r *Recorder) NodeInput(nodeID string, seq int, input map[string]any) {
	payload := entity.JSONObject(input)
	if err := r.nodeExecDao.UpdateInput(r.ctx, r.executionID, int32(seq), &payload); err != nil {
		logs.CtxErrorf(r.ctx, "[workflow] persist node input %s#%d failed: %v", nodeID, seq, err)
	}
}

func (r *Recorder) NodeSegment(nodeID string, seq int, segments []executor.Segment) {
	if len(segments) == 0 {
		return
	}
	r.segments.Store(seq, segments)
}

func (r *Recorder) NodeDelta(nodeID string, seq int, delta string) {
	if r.events == nil || delta == "" {
		return
	}
	r.events.Publish(executor.ExecutionEvent{
		Type:        "workflow.node.delta",
		ExecutionID: r.executionID,
		NodeID:      nodeID,
		Seq:         int32(seq),
		Delta:       delta,
	})
}

func (r *Recorder) NodeEnd(nodeID string, nodeType string, seq int, status executor.NodeStatus, output map[string]any, err error) {
	now := time.Now().UnixMilli()
	startedAt := now
	if value, loaded := r.startedAt.LoadAndDelete(seq); loaded {
		startedAt = value.(int64)
	}
	errMsg := ""
	if err != nil {
		errMsg = err.Error()
	}
	node := &entity.NodeExecution{
		ExecutionID:     r.executionID,
		RootExecutionID: r.rootExecutionID,
		WorkflowID:      r.workflowID,
		NodeID:          nodeID,
		NodeType:        nodeType,
		Seq:             int32(seq),
		Status:          nodeStatus(status),
		Output:          output,
		Error:           errMsg,
		StartedAt:       startedAt,
		FinishedAt:      now,
	}
	if usage, ok := output["usage"].(map[string]any); ok {
		node.PromptTokens, _ = conv.ToInt64(usage["prompt_tokens"])
		node.CompletionTokens, _ = conv.ToInt64(usage["completion_tokens"])
	}
	if cost, ok := conv.ToInt64(output["cost_micro_usd"]); ok {
		node.Cost = cost
	}
	if node.Input == nil {
		if cfg, ok := r.nodeConfigs[nodeID]; ok {
			node.Input = entity.JSONObject{"config": cfg}
		}
	}
	r.upsert(node)
	r.finishSpan(nodeID, nodeType, seq, status, startedAt, now, node.PromptTokens, node.CompletionTokens, node.Cost, errMsg)
}

func (r *Recorder) upsert(node *entity.NodeExecution) {
	if err := r.nodeExecDao.Upsert(r.ctx, node); err != nil {
		logs.CtxErrorf(r.ctx, "[workflow] persist node execution %s#%d failed: %v", node.NodeID, node.Seq, err)
	}
}

func (r *Recorder) finishSpan(nodeID, nodeType string, seq int, status executor.NodeStatus, startAt, endAt, promptTokens, completionTokens, costMicroUSD int64, errMsg string) {
	if r.tracer == nil {
		return
	}
	spanID, loaded := r.spanIDs.LoadAndDelete(seq)
	if !loaded {
		return
	}

	if value, ok := r.segments.LoadAndDelete(seq); ok {
		segments := value.([]executor.Segment)
		for _, seg := range segments {
			if err := r.tracer.Child(r.ctx, r.executionID, r.spaceID, spanID.(int64), seg); err != nil {
				logs.CtxErrorf(r.ctx, "[workflow] persist node segment %s#%d/%s failed: %v", nodeID, seq, seg.Name, err)
			}
		}
	}
	meta, marshalErr := json.Marshal(map[string]any{
		"node_type":      nodeType,
		"seq":            seq,
		"cost_micro_usd": costMicroUSD,
		"error":          errMsg,
	})
	if marshalErr != nil {
		meta = []byte("{}")
	}
	if err := r.tracer.Finish(r.ctx, spanID.(int64), startAt, endAt, status == executor.NodeStatusSuccess, promptTokens, completionTokens, string(meta)); err != nil {
		logs.CtxErrorf(r.ctx, "[workflow] finish node span %s#%d failed: %v", nodeID, seq, err)
	}
}

func nodeStatus(status executor.NodeStatus) entity.NodeExec {
	switch status {
	case executor.NodeStatusSuccess:
		return entity.NodeExecSuccess
	case executor.NodeStatusFailure:
		return entity.NodeExecFailed
	case executor.NodeStatusSkipped:
		return entity.NodeExecSkipped
	default:
		return entity.NodeExecRunning
	}
}
