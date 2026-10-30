package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"gorm.io/gorm"
)

func NewRunDAO(db *gorm.DB) *RunDAO {
	return &RunDAO{
		query: query.Use(db),
	}
}

type RunDAO struct {
	query *query.Query
}

func (r *RunDAO) Create(ctx context.Context, runDO *entity.Run) error {
	runPO := runDo2Po(runDO)
	err := r.query.RunRecord.WithContext(ctx).Create(runPO)
	if err != nil {
		return fmt.Errorf("create run record: %w", err)
	}
	runDO.ID = runPO.ID
	return nil
}

func (r *RunDAO) StepToInProgress(ctx context.Context, runID int64) error {
	res, err := r.query.RunRecord.WithContext(ctx).Where(r.query.RunRecord.ID.Eq(runID)).
		UpdateSimple(
			r.query.RunRecord.Status.Value(string(entity.RunStatusInProgress)),
		)
	if err != nil {
		return fmt.Errorf("update run record: %w", err)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("update run record: run %d not found", runID)
	}
	return nil
}

func (r *RunDAO) StepToCompleted(ctx context.Context, runID, firstTokenAt int64, usage *entity.Usage) error {
	runPO := &model.RunRecord{
		Status:       string(entity.RunStatusCompleted),
		Usage:        usage,
		FirstTokenAt: firstTokenAt,
		CompletedAt:  time.Now().UnixMilli(),
		UpdatedAt:    time.Now().UnixMilli(),
	}
	res, err := r.query.RunRecord.WithContext(ctx).Where(r.query.RunRecord.ID.Eq(runID)).
		Select(
			r.query.RunRecord.Status,
			r.query.RunRecord.FirstTokenAt,
			r.query.RunRecord.CompletedAt,
			r.query.RunRecord.Usage,
			r.query.RunRecord.UpdatedAt,
		).Updates(runPO)
	if err != nil {
		return fmt.Errorf("update run record: %w", err)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("update run record: run %d not found", runID)
	}
	return nil
}

func (r *RunDAO) StepToFailed(ctx context.Context, runID int64, lastErr string) error {
	runPO := &model.RunRecord{
		Status:    string(entity.RunStatusFailed),
		LastError: lastErr,
		FailedAt:  time.Now().UnixMilli(),
		UpdatedAt: time.Now().UnixMilli(),
	}
	res, err := r.query.RunRecord.WithContext(ctx).Where(r.query.RunRecord.ID.Eq(runID)).
		Select(
			r.query.RunRecord.Status,
			r.query.RunRecord.LastError,
			r.query.RunRecord.FailedAt,
			r.query.RunRecord.UpdatedAt,
		).Updates(runPO)
	if err != nil {
		return fmt.Errorf("update run record: %w", err)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("update run record: run %d not found", runID)
	}
	return nil
}

func (r *RunDAO) GetByID(ctx context.Context, runID int64) (*entity.Run, error) {
	runPO, err := r.query.RunRecord.WithContext(ctx).Where(r.query.RunRecord.ID.Eq(runID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, fmt.Errorf(`run record not found: id=%d`, runID)
	}
	if err != nil {
		return nil, fmt.Errorf("get run record: %w", err)
	}
	return runPo2Do(runPO), nil
}

func (r *RunDAO) ListBySection(ctx context.Context, conversationID, sectionID int64, limit int) ([]*entity.Run, error) {
	runPOs, err := r.query.RunRecord.WithContext(ctx).Where(
		r.query.RunRecord.ConversationID.Eq(conversationID),
		r.query.RunRecord.SectionID.Eq(sectionID),
	).Order(r.query.RunRecord.ID.Desc()).Limit(limit).Find()
	if err != nil {
		return nil, fmt.Errorf(`find run records: %w`, err)
	}
	return slices.Transform(runPOs, runPo2Do), nil
}

func (r *RunDAO) ListByConversation(ctx context.Context, conversationID int64, sectionID int64, limit int) ([]*entity.Run, error) {
	if limit <= 0 {
		limit = 50
	}
	q := r.query.RunRecord.WithContext(ctx).Where(r.query.RunRecord.ConversationID.Eq(conversationID))
	if sectionID > 0 {
		q = q.Where(r.query.RunRecord.SectionID.Eq(sectionID))
	}
	runDOs, err := q.Order(r.query.RunRecord.ID.Desc()).Limit(limit).Find()
	if err != nil {
		return nil, fmt.Errorf(`find run records: %w`, err)
	}
	slices.Reverse(runDOs)
	return slices.Transform(runDOs, runPo2Do), nil
}

func runDo2Po(runDO *entity.Run) *model.RunRecord {
	return &model.RunRecord{
		ID:             runDO.ID,
		ConversationID: runDO.ConversationID,
		SectionID:      runDO.SectionID,
		AgentID:        runDO.AgentID,
		ModelID:        runDO.ModelID,
		UserID:         runDO.UserID,
		Source:         int16(runDO.Source),
		Status:         string(runDO.Status),
		CreatorID:      runDO.CreatorID,
		FailedAt:       runDO.FailedAt,
		FirstTokenAt:   runDO.FirstTokenAt,
		CompletedAt:    runDO.CompletedAt,
		LastError:      runDO.LastError,
		ChatRequest:    runDO.ChatRequest,
		Ext:            runDO.Ext,
		Usage:          runDO.Usage,
	}
}

func runPo2Do(runDO *model.RunRecord) *entity.Run {
	return &entity.Run{
		ID:             runDO.ID,
		ConversationID: runDO.ConversationID,
		SectionID:      runDO.SectionID,
		AgentID:        runDO.AgentID,
		ModelID:        runDO.ModelID,
		UserID:         runDO.UserID,
		Source:         entity.RunSource(runDO.Source),
		Status:         entity.RunStatus(runDO.Status),
		CreatorID:      runDO.CreatorID,
		FailedAt:       runDO.FailedAt,
		FirstTokenAt:   runDO.FirstTokenAt,
		CompletedAt:    runDO.CompletedAt,
		LastError:      runDO.LastError,
		ChatRequest:    runDO.ChatRequest,
		Ext:            runDO.Ext,
		Usage:          runDO.Usage,
		CreatedAt:      runDO.CreatedAt,
		UpdatedAt:      runDO.UpdatedAt,
	}
}
