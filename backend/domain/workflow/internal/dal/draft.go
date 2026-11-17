package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewDraftDAO(db *gorm.DB) *DraftDAO {
	return &DraftDAO{
		query: query.Use(db),
	}
}

type DraftDAO struct {
	query *query.Query
}

func (dao *DraftDAO) Create(ctx context.Context, draftDO *entity.Draft) error {
	draftPO := draftDo2Po(draftDO)
	if err := dao.query.WorkflowDraft.WithContext(ctx).Create(draftPO); err != nil {
		return fmt.Errorf("create workflow draft: %w", err)
	}
	draftDO.ID = draftPO.ID
	draftDO.CreatedAt = draftPO.CreatedAt
	draftDO.UpdatedAt = draftPO.UpdatedAt
	return nil
}

func (dao *DraftDAO) GetByWorkflowID(ctx context.Context, workflowID int64) (*entity.Draft, error) {
	draftPO, err := dao.query.WorkflowDraft.WithContext(ctx).Where(dao.query.WorkflowDraft.WorkflowID.Eq(workflowID)).First()
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, errorx.New(errno.ErrWorkflowNotFoundCode)
		}
		return nil, fmt.Errorf("get workflow draft %d: %w", workflowID, err)
	}
	return draftPo2Do(draftPO), nil
}

func (dao *DraftDAO) SaveWithSnapshot(ctx context.Context, snapshotDO *entity.Snapshot) error {
	schemaPO := canvasDo2Po(snapshotDO.Schema)

	return dao.query.Transaction(func(tx *query.Query) error {
		if err := tx.WorkflowSnapshot.WithContext(ctx).Create(&model.WorkflowSnapshot{
			WorkflowID:   snapshotDO.WorkflowID,
			CommitID:     snapshotDO.CommitID,
			BaseCommitID: snapshotDO.BaseCommitID,
			SchemaJSON:   schemaPO,
			Message:      snapshotDO.Message,
			Kind:         int16(snapshotDO.Kind),
			CreatorID:    snapshotDO.CreatorID,
			CreatedAt:    snapshotDO.CreatedAt,
		}); err != nil {
			return fmt.Errorf("create workflow snapshot %d: %w", snapshotDO.CommitID, err)
		}
		d := tx.WorkflowDraft
		res, err := d.WithContext(ctx).Where(d.WorkflowID.Eq(snapshotDO.WorkflowID), d.CommitID.Eq(snapshotDO.BaseCommitID)).Updates(map[string]interface{}{
			"commit_id":   snapshotDO.CommitID,
			"schema_json": schemaPO,
			"updated_at":  time.Now().UnixMilli(),
		})
		if err != nil {
			return fmt.Errorf("bump workflow draft %d: %w", snapshotDO.WorkflowID, err)
		}
		if res.RowsAffected == 0 {
			return errorx.New(errno.ErrWorkflowCommitConflictCode)
		}
		return nil
	})
}

func (dao *DraftDAO) Delete(ctx context.Context, workflowID int64) error {
	d := dao.query.WorkflowDraft
	if _, err := d.WithContext(ctx).Where(d.WorkflowID.Eq(workflowID)).Updates(map[string]interface{}{
		"deleted_at": time.Now().UnixMilli(),
	}); err != nil {
		return fmt.Errorf("delete workflow draft %d: %w", workflowID, err)
	}
	return nil
}

func draftDo2Po(draftDO *entity.Draft) *model.WorkflowDraft {
	return &model.WorkflowDraft{
		WorkflowID: draftDO.WorkflowID,
		CommitID:   draftDO.CommitID,
		SchemaJSON: &draftDO.Schema,
		CreatorID:  draftDO.CreatorID,
		CreatedAt:  draftDO.CreatedAt,
		UpdatedAt:  draftDO.UpdatedAt,
	}
}

func draftPo2Do(draftPO *model.WorkflowDraft) *entity.Draft {
	return &entity.Draft{
		ID:         draftPO.ID,
		WorkflowID: draftPO.WorkflowID,
		CommitID:   draftPO.CommitID,
		Schema:     canvasPo2Do(draftPO.SchemaJSON),
		CreatorID:  draftPO.CreatorID,
		CreatedAt:  draftPO.CreatedAt,
		UpdatedAt:  draftPO.UpdatedAt,
	}
}

func canvasDo2Po(canvasDO entity.Canvas) *entity.Canvas {
	if canvasDO == nil {
		return &entity.Canvas{}
	}
	return &canvasDO
}

func canvasPo2Do(canvasPO *entity.Canvas) entity.Canvas {
	if canvasPO == nil {
		return nil
	}
	return *canvasPO
}
