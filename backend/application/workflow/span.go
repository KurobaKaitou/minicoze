package workflow

import (
	"context"
	"encoding/json"

	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	conversationRepository "github.com/KurobaKaitou/minicoze/backend/domain/conversation/repository"
	workflowEntity "github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	workflowExecutor "github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
	workflowRepository "github.com/KurobaKaitou/minicoze/backend/domain/workflow/repository"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/ternary"
)

type nodeSpanAdapter struct {
	spanRepo conversationRepository.SpanRepository
}

var (
	_ workflowRepository.NodeSpanReader = (*nodeSpanAdapter)(nil)
	_ workflowExecutor.SpanTracer       = (*nodeSpanAdapter)(nil)
)

func (n *nodeSpanAdapter) Start(ctx context.Context, executionID, spaceID int64, nodeID string, at int64) (int64, error) {
	return n.spanRepo.CreateNodeSpan(ctx, &conversationEntity.Span{
		RunID:       0,
		SpaceID:     spaceID,
		ExecutionID: executionID,
		SpanType:    conversationEntity.SpanTypeNode,
		Name:        nodeID,
		Status:      conversationEntity.SpanStatusOK,
		StartAt:     at,
		Meta:        "{}",
		CreatedAt:   at,
	})
}

func (n *nodeSpanAdapter) Finish(ctx context.Context, spanID int64, startAt, endAt int64, ok bool, promptTokens, completionTokens int64, meta string) error {
	status := conversationEntity.SpanStatusOK
	if !ok {
		status = conversationEntity.SpanStatusError
	}
	return n.spanRepo.FinishSpan(ctx, spanID, startAt, endAt, status, promptTokens, completionTokens, meta)
}

func (n *nodeSpanAdapter) Child(ctx context.Context, executionID, spaceID, parentSpanID int64, segment workflowExecutor.Segment) error {
	meta, err := json.Marshal(segment.Meta)
	if err != nil || len(meta) == 0 {
		meta = []byte("{}")
	}
	duration := segment.EndAt - segment.StartAt
	_, err = n.spanRepo.CreateNodeSpan(ctx, &conversationEntity.Span{
		RunID:            0,
		SpaceID:          spaceID,
		ParentSpanID:     parentSpanID,
		ExecutionID:      executionID,
		SpanType:         toSpanType(segment.SpanType),
		Name:             segment.Name,
		Status:           toSpanStatus(segment.Status),
		StartAt:          segment.StartAt,
		EndAt:            segment.EndAt,
		DurationMs:       ternary.IFElse(duration < 0, 0, duration),
		PromptTokens:     segment.PromptTokens,
		CompletionTokens: segment.CompletionTokens,
		Meta:             string(meta),
		CreatedAt:        segment.StartAt,
	})
	return err
}

func (n *nodeSpanAdapter) ListByExecution(ctx context.Context, executionID int64) ([]*workflowEntity.SpanView, error) {
	spanDOs, err := n.spanRepo.ListByExecution(ctx, executionID)
	if err != nil {
		return nil, err
	}
	return slices.Transform(spanDOs, func(spanDO *conversationEntity.Span) *workflowEntity.SpanView {
		return &workflowEntity.SpanView{
			ID:               spanDO.ID,
			NodeID:           spanDO.Name,
			Name:             spanDO.Name,
			ParentSpanID:     spanDO.ParentSpanID,
			SpanType:         string(spanDO.SpanType),
			Status:           string(spanDO.Status),
			StartAt:          spanDO.StartAt,
			EndAt:            spanDO.EndAt,
			DurationMs:       spanDO.DurationMs,
			PromptTokens:     spanDO.PromptTokens,
			CompletionTokens: spanDO.CompletionTokens,
			Meta:             spanDO.Meta,
		}
	}), nil
}

// toSpanType / toSpanStatus：executor 词汇 → trace_span 枚举（映射只在这里做）
func toSpanType(t workflowExecutor.SegmentType) conversationEntity.SpanType {
	switch t {
	case workflowExecutor.SegmentTypeLLM:
		return conversationEntity.SpanTypeLLM
	case workflowExecutor.SegmentTypeTool:
		return conversationEntity.SpanTypeTool
	case workflowExecutor.SegmentTypeRetrieve:
		return conversationEntity.SpanTypeRetrieve
	default:
		return conversationEntity.SpanTypeNode
	}
}

func toSpanStatus(s workflowExecutor.SegmentStatus) conversationEntity.SpanStatus {
	switch s {
	case workflowExecutor.SegmentStatusOK:
		return conversationEntity.SpanStatusOK
	case workflowExecutor.SegmentStatusDegraded:
		return conversationEntity.SpanStatusDegraded
	default:
		return conversationEntity.SpanStatusError
	}
}
