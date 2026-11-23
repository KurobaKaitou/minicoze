package executor

import (
	"context"
)

type SegmentType string

const (
	SegmentTypeLLM      SegmentType = "llm"
	SegmentTypeTool     SegmentType = "tool"
	SegmentTypeRetrieve SegmentType = "retrieve"
)

type SegmentStatus string

const (
	SegmentStatusOK       SegmentStatus = "ok"
	SegmentStatusError    SegmentStatus = "error"
	SegmentStatusDegraded SegmentStatus = "degraded"
)

type Segment struct {
	SpanType         SegmentType // llm / tool / retrieve ...
	Name             string      // 片段名（模型名 / 工具名）
	StartAt          int64
	EndAt            int64
	Status           SegmentStatus // ok / error / degraded
	PromptTokens     int64
	CompletionTokens int64
	Meta             map[string]any // 额外信息，落 jsonb
}

type SpanTracer interface {
	Start(ctx context.Context, executionID, spaceID int64, nodeID string, at int64) (int64, error)
	Finish(ctx context.Context, spanID int64, startAt, endAt int64, ok bool, promptTokens, completionTokens int64, meta string) error
	Child(ctx context.Context, executionID, spaceID, parentSpanID int64, segment Segment) error
}
