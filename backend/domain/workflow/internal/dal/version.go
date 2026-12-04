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
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewVersionDAO(db *gorm.DB) *VersionDAO {
	return &VersionDAO{
		query: query.Use(db),
	}
}

type VersionDAO struct {
	query *query.Query
}

func (dao *VersionDAO) CreateAndPublish(ctx context.Context, versionDO *entity.Version) error {
	return dao.query.Transaction(func(tx *query.Query) error {
		versionPO := versionDo2Po(versionDO)
		if err := tx.WorkflowVersion.WithContext(ctx).Create(versionPO); err != nil {
			return fmt.Errorf("create workflow version %s: %w", versionDO.Version, err)
		}
		versionDO.ID = versionPO.ID
		versionDO.CreatedAt = versionPO.CreatedAt

		m := tx.WorkflowMeta
		if _, err := m.WithContext(ctx).Where(m.ID.Eq(versionDO.WorkflowID)).UpdateSimple(
			m.LatestVersion.Value(versionDO.Version),
		); err != nil {
			return fmt.Errorf("update workflow latest version %d: %w", versionDO.WorkflowID, err)
		}
		return nil
	})
}

func (dao *VersionDAO) GetLatest(ctx context.Context, workflowID int64) (*entity.Version, error) {
	v := dao.query.WorkflowVersion
	versionPO, err := v.WithContext(ctx).Where(v.WorkflowID.Eq(workflowID)).Order(v.CreatedAt.Desc(), v.ID.Desc()).First()
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, errorx.New(errno.ErrWorkflowVersionNotFoundCode)
		}
		return nil, fmt.Errorf("get latest version %d: %w", workflowID, err)
	}
	return versionPo2Do(versionPO), nil
}

func (dao *VersionDAO) ListByWorkflowID(ctx context.Context, workflowID int64) ([]*entity.Version, error) {
	v := dao.query.WorkflowVersion
	versionPOs, err := v.WithContext(ctx).Where(v.WorkflowID.Eq(workflowID)).Order(v.CreatedAt.Desc(), v.ID.Desc()).Find()
	if err != nil {
		return nil, fmt.Errorf("list workflow version %d: %w", workflowID, err)
	}
	return slices.Transform(versionPOs, versionPo2Do), nil
}

func (dao *VersionDAO) Delete(ctx context.Context, workflowID int64) error {
	v := dao.query.WorkflowVersion
	if _, err := v.WithContext(ctx).Where(v.WorkflowID.Eq(workflowID)).Updates(map[string]interface{}{
		"deleted_at": time.Now().UnixMilli(),
	}); err != nil {
		return fmt.Errorf("delete workflow version %d: %w", workflowID, err)
	}
	return nil
}

func versionDo2Po(versionDO *entity.Version) *model.WorkflowVersion {
	return &model.WorkflowVersion{
		ID:          versionDO.ID,
		WorkflowID:  versionDO.WorkflowID,
		Version:     versionDO.Version,
		CommitID:    versionDO.CommitID,
		SchemaJSON:  canvasDo2Po(versionDO.Schema),
		Description: versionDO.Description,
		CreatorID:   versionDO.CreatorID,
	}
}

func versionPo2Do(versionPO *model.WorkflowVersion) *entity.Version {
	return &entity.Version{
		ID:          versionPO.ID,
		WorkflowID:  versionPO.WorkflowID,
		Version:     versionPO.Version,
		CommitID:    versionPO.CommitID,
		Schema:      canvasPo2Do(versionPO.SchemaJSON),
		Description: versionPO.Description,
		CreatorID:   versionPO.CreatorID,
		CreatedAt:   versionPO.CreatedAt,
	}
}
