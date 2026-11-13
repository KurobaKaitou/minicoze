package dal

import (
	"context"
	"errors"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewSnapshotDAO(db *gorm.DB) *SnapshotDAO {
	return &SnapshotDAO{
		query: query.Use(db),
	}
}

type SnapshotDAO struct {
	query *query.Query
}

func (dao *SnapshotDAO) Create(ctx context.Context, snapshotDO *entity.Snapshot) error {
	snapshotPO := snapshotDo2Po(snapshotDO)
	if err := dao.query.WorkflowSnapshot.WithContext(ctx).Create(snapshotPO); err != nil {
		return fmt.Errorf("create workflow snapshot failed: %w", err)
	}
	snapshotDO.ID = snapshotPO.ID
	snapshotDO.CreatedAt = snapshotPO.CreatedAt
	return nil
}

func (dao *SnapshotDAO) GetByCommitID(ctx context.Context, workflowID, commitID int64) (*entity.Snapshot, error) {
	s := dao.query.WorkflowSnapshot
	snapshotPO, err := s.WithContext(ctx).Where(s.WorkflowID.Eq(workflowID), s.CommitID.Eq(commitID)).First()
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, errorx.New(errno.ErrWorkflowSnapshotNotFoundCode)
		}
		return nil, fmt.Errorf("get workflow snapshot failed: %w", err)
	}
	return snapshotPo2Do(snapshotPO), nil
}

func (dao *SnapshotDAO) ListByWorkflowID(ctx context.Context, workflowID int64, limit int32) ([]*entity.Snapshot, error) {
	if limit <= 0 {
		limit = 50
	}
	s := dao.query.WorkflowSnapshot
	snapshotPOs, err := s.WithContext(ctx).Where(s.WorkflowID.Eq(workflowID)).Order(s.CreatedAt.Desc(), s.ID.Desc()).Limit(int(limit)).Find()
	if err != nil {
		return nil, fmt.Errorf("list workflow snapshots failed %d: %w", workflowID, err)
	}
	return slices.Transform(snapshotPOs, snapshotPo2Do), nil
}

func snapshotDo2Po(snapshotDO *entity.Snapshot) *model.WorkflowSnapshot {
	return &model.WorkflowSnapshot{
		ID:           snapshotDO.ID,
		WorkflowID:   snapshotDO.WorkflowID,
		CommitID:     snapshotDO.CommitID,
		BaseCommitID: snapshotDO.BaseCommitID,
		SchemaJSON:   canvasDo2Po(snapshotDO.Schema),
		Message:      snapshotDO.Message,
		Kind:         int16(snapshotDO.Kind),
		CreatorID:    snapshotDO.CreatorID,
	}
}

func snapshotPo2Do(snapshotPO *model.WorkflowSnapshot) *entity.Snapshot {
	return &entity.Snapshot{
		ID:           snapshotPO.ID,
		WorkflowID:   snapshotPO.WorkflowID,
		CommitID:     snapshotPO.CommitID,
		BaseCommitID: snapshotPO.BaseCommitID,
		Schema:       canvasPo2Do(snapshotPO.SchemaJSON),
		Message:      snapshotPO.Message,
		Kind:         entity.SnapshotKind(snapshotPO.Kind),
		CreatorID:    snapshotPO.CreatorID,
		CreatedAt:    snapshotPO.CreatedAt,
	}
}
