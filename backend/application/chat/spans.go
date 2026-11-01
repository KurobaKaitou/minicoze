package chat

import (
	"context"

	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	conversationService "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/cloudwego/hertz/pkg/common/json"
)

type spanCollector struct {
	runID     int64
	spaceID   int64
	modelName string
	spans     []*conversationEntity.Span
}

func newSpanCollector(runID, spaceID int64, modelName string) *spanCollector {
	return &spanCollector{
		runID:     runID,
		spaceID:   spaceID,
		modelName: modelName,
	}
}

func (c *spanCollector) addLLMSpan(start, end int64, tokens *conversationEntity.Usage, status conversationEntity.SpanStatus, meta map[string]any) {
	if c == nil {
		return
	}
	span := &conversationEntity.Span{
		RunID:      c.runID,
		SpaceID:    c.spaceID,
		SpanType:   conversationEntity.SpanTypeLLM,
		Name:       c.modelName,
		Status:     status,
		StartAt:    start,
		EndAt:      end,
		DurationMs: durationMs(start, end),
		Meta:       encodeSpanMeta(meta),
	}
	if tokens != nil {
		span.PromptTokens = tokens.InputTokens
		span.CompletionTokens = tokens.OutputTokens
	}
	c.spans = append(c.spans, span)
}

func (c *spanCollector) addToolSpan(start, end int64, name string, status conversationEntity.SpanStatus, meta map[string]any) {
	if c == nil {
		return
	}
	c.spans = append(c.spans, &conversationEntity.Span{
		RunID:      c.runID,
		SpaceID:    c.spaceID,
		SpanType:   conversationEntity.SpanTypeTool,
		Name:       name,
		Status:     status,
		StartAt:    start,
		EndAt:      end,
		DurationMs: durationMs(start, end),
		Meta:       encodeSpanMeta(meta),
	})
}

func (c *spanCollector) addRetrieveSpan(start, end int64, status conversationEntity.SpanStatus, meta map[string]any) {
	if c == nil {
		return
	}
	c.spans = append(c.spans, &conversationEntity.Span{
		RunID:      c.runID,
		SpaceID:    c.spaceID,
		SpanType:   conversationEntity.SpanTypeRetrieve,
		Name:       "knowledge.recall",
		Status:     status,
		StartAt:    start,
		EndAt:      end,
		DurationMs: durationMs(start, end),
		Meta:       encodeSpanMeta(meta),
	})
}

func (c *spanCollector) addRunSpan(start, end int64, status conversationEntity.SpanStatus, meta map[string]any) {
	if c == nil {
		return
	}
	c.spans = append(c.spans, &conversationEntity.Span{
		RunID:      c.runID,
		SpaceID:    c.spaceID,
		SpanType:   conversationEntity.SpanTypeRun,
		Name:       c.modelName,
		Status:     status,
		StartAt:    start,
		EndAt:      end,
		DurationMs: durationMs(start, end),
		Meta:       encodeSpanMeta(meta),
	})
}

func (c *spanCollector) flush(ctx context.Context, svc conversationService.ConversationService) {
	if c == nil || len(c.spans) == 0 {
		return
	}
	flushCtx := context.WithoutCancel(ctx)
	if err := svc.CreateRunSpans(flushCtx, c.spans); err != nil {
		logs.CtxWarnf(ctx, "[chat] run %d persist %d spans failed: %v", c.runID, len(c.spans), err)
	}
}

func durationMs(start, end int64) int64 {
	if end <= start {
		return 0
	}
	return end - start
}

func encodeSpanMeta(meta map[string]any) string {
	if len(meta) == 0 {
		return "{}"
	}
	raw, err := json.Marshal(meta)
	if err != nil {
		return "{}"
	}
	return string(raw)
}

func toolSpanStatus(errMsg string) conversationEntity.SpanStatus {
	if errMsg != "" {
		return conversationEntity.SpanStatusError
	}
	return conversationEntity.SpanStatusOK
}

func truncateForMeta(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "..."
}
