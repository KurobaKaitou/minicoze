package dal

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"gorm.io/gorm"
)

const spanBatchSize = 100

func NewSpanDAO(db *gorm.DB) *SpanDAO {
	return &SpanDAO{
		query: query.Use(db),
	}
}

type SpanDAO struct {
	query *query.Query
}

func (dao *SpanDAO) CreateBatch(ctx context.Context, spans []*entity.Span) error {
	if len(spans) == 0 {
		return nil
	}
	spanPOs := slices.Transform(spans, spanDo2Po)
	if err := dao.query.TraceSpan.WithContext(ctx).CreateInBatches(spanPOs, spanBatchSize); err != nil {
		return fmt.Errorf("create %d trace span: %w", len(spanPOs), err)
	}
	for i, po := range spanPOs {
		spans[i].ID = po.ID
	}
	return nil
}

func (dao *SpanDAO) ListByRun(ctx context.Context, runID int64, limit int) ([]*entity.Span, error) {
	if limit <= 0 {
		limit = 100
	}
	spanPOs, err := dao.query.TraceSpan.WithContext(ctx).
		Where(dao.query.TraceSpan.RunID.Eq(runID)).
		Order(dao.query.TraceSpan.StartAt, dao.query.TraceSpan.ID).
		Limit(limit).
		Find()
	if err != nil {
		return nil, fmt.Errorf("list trace spans of run %d: %w", runID, err)
	}
	return slices.Transform(spanPOs, spanPo2Do), nil
}

func (dao *SpanDAO) CreateNodeSpan(ctx context.Context, spanDO *entity.Span) (int64, error) {
	spanPO := spanDo2Po(spanDO)
	if err := dao.query.TraceSpan.WithContext(ctx).Create(spanPO); err != nil {
		return 0, fmt.Errorf("create trace span: %w", err)
	}
	return spanPO.ID, nil
}

func (dao *SpanDAO) FinishSpan(ctx context.Context, spanID int64, startAt, endAt int64, status entity.SpanStatus, promptTokens, completionTokens int64, meta string) error {
	t := dao.query.TraceSpan
	duration := endAt - startAt
	if duration < 0 {
		duration = 0
	}
	res, err := t.WithContext(ctx).Where(t.ID.Eq(spanID)).
		UpdateSimple(
			t.EndAt.Value(endAt),
			t.DurationMs.Value(duration),
			t.Status.Value(string(status)),
			t.PromptTokens.Value(promptTokens),
			t.CompletionTokens.Value(completionTokens),
			t.Meta.Value(meta),
		)
	if err != nil {
		return fmt.Errorf("update trace span: %w", err)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("update trace span: no rows affected")
	}
	return nil
}

func (dao *SpanDAO) ListByExecution(ctx context.Context, executionID int64) ([]*entity.Span, error) {
	t := dao.query.TraceSpan
	spanPOs, err := t.WithContext(ctx).Where(t.ExecutionID.Eq(executionID)).Order(t.StartAt, t.ID).Find()
	if err != nil {
		return nil, fmt.Errorf("list trace spans of execution %d: %w", executionID, err)
	}
	return slices.Transform(spanPOs, spanPo2Do), nil
}

func spanDo2Po(spanDO *entity.Span) *model.TraceSpan {
	return &model.TraceSpan{
		ID:               spanDO.ID,
		RunID:            spanDO.RunID,
		SpaceID:          spanDO.SpaceID,
		ParentSpanID:     spanDO.ParentSpanID,
		ExecutionID:      spanDO.ExecutionID,
		SpanType:         string(spanDO.SpanType),
		Name:             spanDO.Name,
		Status:           string(spanDO.Status),
		StartAt:          spanDO.StartAt,
		EndAt:            spanDO.EndAt,
		DurationMs:       spanDO.DurationMs,
		PromptTokens:     spanDO.PromptTokens,
		CompletionTokens: spanDO.CompletionTokens,
		Meta:             spanDO.Meta,
		CreatedAt:        spanDO.CreatedAt,
	}
}

func spanPo2Do(spanPO *model.TraceSpan) *entity.Span {
	return &entity.Span{
		ID:               spanPO.ID,
		RunID:            spanPO.RunID,
		SpaceID:          spanPO.SpaceID,
		ParentSpanID:     spanPO.ParentSpanID,
		ExecutionID:      spanPO.ExecutionID,
		SpanType:         entity.SpanType(spanPO.SpanType),
		Name:             spanPO.Name,
		Status:           entity.SpanStatus(spanPO.Status),
		StartAt:          spanPO.StartAt,
		EndAt:            spanPO.EndAt,
		DurationMs:       spanPO.DurationMs,
		PromptTokens:     spanPO.PromptTokens,
		CompletionTokens: spanPO.CompletionTokens,
		Meta:             spanPO.Meta,
		CreatedAt:        spanPO.CreatedAt,
	}

}
