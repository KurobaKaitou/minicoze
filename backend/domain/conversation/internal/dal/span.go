package dal

import (
	"context"
	"fmt"
	"time"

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
	now := time.Now().UnixMilli()
	spanPOs := slices.Transform(spans, func(spanDO *entity.Span) *model.TraceSpan {
		if spanDO.CreatedAt == 0 {
			spanDO.CreatedAt = now
		}
		return spanDo2Po(spanDO)
	})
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

func spanDo2Po(spanDO *entity.Span) *model.TraceSpan {
	return &model.TraceSpan{
		ID:               spanDO.ID,
		RunID:            spanDO.RunID,
		SpaceID:          spanDO.SpaceID,
		ParentSpanID:     spanDO.ParentSpanID,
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
