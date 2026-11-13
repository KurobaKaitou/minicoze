package dal

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewMetaDAO(db *gorm.DB) *MetaDAO {
	return &MetaDAO{
		query: query.Use(db),
	}
}

type MetaDAO struct {
	query *query.Query
}

func (dao *MetaDAO) Create(ctx context.Context, metaDO *entity.Meta) error {
	metaPO := metaDo2Po(metaDO)
	if err := dao.query.WorkflowMeta.WithContext(ctx).Create(metaPO); err != nil {
		return fmt.Errorf("create meta failed: %w", err)
	}
	metaDO.ID = metaPO.ID
	metaDO.CreatedAt = metaPO.CreatedAt
	metaDO.UpdatedAt = metaPO.UpdatedAt
	return nil
}

func (dao *MetaDAO) GetByID(ctx context.Context, workflowID int64) (*entity.Meta, error) {
	m := dao.query.WorkflowMeta
	metaPO, err := m.WithContext(ctx).Where(m.ID.Eq(workflowID)).First()
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, errorx.New(errno.ErrWorkflowNotFoundCode)
		}
		return nil, fmt.Errorf("get workflow meta %d: %w", workflowID, err)
	}
	return metaPo2Do(metaPO), nil
}

func (dao *MetaDAO) List(ctx context.Context, spaceID int64, keyword string, offset, limit int) ([]*entity.Meta, int64, error) {
	q := dao.query.WorkflowMeta.WithContext(ctx).Where(dao.query.WorkflowMeta.SpaceID.Eq(spaceID))
	if keyword != "" {
		q = q.Where(dao.query.WorkflowMeta.Name.Like("%" + keyword + "%"))
	}
	metaPOs, total, err := q.Order(dao.query.WorkflowMeta.UpdatedAt.Desc()).FindByPage(offset, limit)
	if err != nil {
		return nil, 0, fmt.Errorf("list workflow meta: %w", err)
	}
	return slices.Transform(metaPOs, metaPo2Do), total, nil
}

func (dao *MetaDAO) UpdateInfo(ctx context.Context, workflowID int64, name, description, iconURI string) error {
	m := dao.query.WorkflowMeta
	res, err := m.WithContext(ctx).Where(m.ID.Eq(workflowID)).UpdateSimple(
		m.Name.Value(name),
		m.Description.Value(description),
		m.IconURI.Value(iconURI),
	)
	if err != nil {
		return fmt.Errorf("update workflow meta %d: %w", workflowID, err)
	}
	if res.RowsAffected == 0 {
		return errorx.New(errno.ErrWorkflowNotFoundCode)
	}
	return nil
}

func (dao *MetaDAO) Delete(ctx context.Context, workflowID int64) error {
	m := dao.query.WorkflowMeta
	if _, err := m.WithContext(ctx).Where(m.ID.Eq(workflowID)).Updates(map[string]interface{}{
		"deleted_at": time.Now().UnixMilli(),
	}); err != nil {
		return fmt.Errorf("delete workflow meta %d: %w", workflowID, err)
	}
	return nil
}

func (dao *MetaDAO) CascadeDelete(ctx context.Context, workflowID int64) error {
	return dao.query.Transaction(func(tx *query.Query) error {
		r := tx.WorkflowReference
		count, err := r.WithContext(ctx).Where(r.ReferWorkflowID.Eq(workflowID)).Count()
		if err != nil {
			return fmt.Errorf("count workflow reference %d: %w", workflowID, err)
		}

		if count > 0 {
			return errorx.New(errno.ErrWorkflowReferencedCode, errorx.KV("count", strconv.FormatInt(count, 10)))
		}

		m := tx.WorkflowMeta
		if _, err := m.WithContext(ctx).Where(m.ID.Eq(workflowID)).Updates(map[string]interface{}{
			"deleted_at": time.Now().UnixMilli(),
		}); err != nil {
			return fmt.Errorf("delete workflow meta %d: %w", workflowID, err)
		}

		d := tx.WorkflowDraft
		if _, err := d.WithContext(ctx).Where(d.WorkflowID.Eq(workflowID)).Updates(map[string]interface{}{
			"deleted_at": time.Now().UnixMilli(),
		}); err != nil {
			return fmt.Errorf("delete workflow draft %d: %w", workflowID, err)
		}

		v := tx.WorkflowVersion
		if _, err := v.WithContext(ctx).Where(v.WorkflowID.Eq(workflowID)).Updates(map[string]interface{}{
			"deleted_at": time.Now().UnixMilli(),
		}); err != nil {
			return fmt.Errorf("delete workflow version %d: %w", workflowID, err)
		}

		if _, err := r.WithContext(ctx).Where(r.WorkflowID.Eq(workflowID)).Delete(); err != nil {
			return fmt.Errorf("clear workflow references %d: %w", workflowID, err)
		}
		return nil
	})
}

func metaDo2Po(metaDO *entity.Meta) *model.WorkflowMeta {
	return &model.WorkflowMeta{
		ID:            metaDO.ID,
		SpaceID:       metaDO.SpaceID,
		CreatorID:     metaDO.CreatorID,
		Name:          metaDO.Name,
		Description:   metaDO.Description,
		IconURI:       metaDO.IconURI,
		LatestVersion: metaDO.LatestVersion,
	}
}

func metaPo2Do(metaPO *model.WorkflowMeta) *entity.Meta {
	return &entity.Meta{
		ID:            metaPO.ID,
		SpaceID:       metaPO.SpaceID,
		CreatorID:     metaPO.CreatorID,
		Name:          metaPO.Name,
		Description:   metaPO.Description,
		IconURI:       metaPO.IconURI,
		LatestVersion: metaPO.LatestVersion,
		CreatedAt:     metaPO.CreatedAt,
		UpdatedAt:     metaPO.UpdatedAt,
	}
}
