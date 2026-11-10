package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewCaseDAO(db *gorm.DB) *CaseDAO {
	return &CaseDAO{
		query: query.Use(db),
	}
}

type CaseDAO struct {
	query *query.Query
}

func (dao *CaseDAO) GetByID(ctx context.Context, caseID int64) (*entity.Case, error) {
	casePO, err := dao.query.EvalCase.WithContext(ctx).Where(dao.query.EvalCase.ID.Eq(caseID)).First()
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, errorx.New(errno.ErrEvalCaseNotFoundCode)
		}
		return nil, fmt.Errorf("get eval cases %d: %w", caseID, err)
	}
	return casePo2Do(casePO), nil
}

func (dao *CaseDAO) Create(ctx context.Context, caseDO *entity.Case) error {
	casePO := caseDo2Po(caseDO)
	if err := dao.query.EvalCase.WithContext(ctx).Create(casePO); err != nil {
		return fmt.Errorf("create eval case: %w", err)
	}
	caseDO.ID = casePO.ID
	caseDO.CreatedAt = casePO.CreatedAt
	caseDO.UpdatedAt = casePO.UpdatedAt
	return nil
}

func (dao *CaseDAO) Update(ctx context.Context, caseDO *entity.Case) error {
	c := dao.query.EvalCase
	res, err := c.WithContext(ctx).Where(c.ID.Eq(caseDO.ID)).
		Select(c.Input, c.Expected, c.Scorers, c.Weight, c.Enabled, c.UpdatedAt).
		Updates(&model.EvalCase{
			Input:    caseDO.Input,
			Expected: caseDO.Expected,
			Scorers:  caseDO.Scorers,
			Weight:   caseDO.Weight,
			Enabled:  caseDO.Enabled,
		})
	if err != nil {
		return fmt.Errorf("update eval case: %w", err)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("update eval case: case %d not found", caseDO.ID)
	}
	return nil
}

func (dao *CaseDAO) Delete(ctx context.Context, caseID int64) error {
	c := dao.query.EvalCase
	res, err := c.WithContext(ctx).Where(c.ID.Eq(caseID)).Updates(map[string]interface{}{
		"deleted_at": time.Now().UnixMilli(),
	})
	if err != nil {
		return fmt.Errorf("delete eval case: %w", err)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("delete eval case: case %d not found", caseID)
	}
	return nil
}

func (dao *CaseDAO) DeleteByDataset(ctx context.Context, datasetID int64) error {
	c := dao.query.EvalCase
	if _, err := c.WithContext(ctx).Where(c.DatasetID.Eq(datasetID)).
		Updates(map[string]interface{}{
			"deleted_at": time.Now().UnixMilli(),
		}); err != nil {
		return fmt.Errorf("delete eval cases of dataset %d: %w", datasetID, err)
	}
	return nil
}

func (dao *CaseDAO) ListByDataset(ctx context.Context, datasetID int64, enabledOnly bool) ([]*entity.Case, error) {
	c := dao.query.EvalCase
	q := c.WithContext(ctx).Where(c.DatasetID.Eq(datasetID))
	if enabledOnly {
		q = q.Where(c.Enabled.Is(true))
	}
	casePOs, err := q.Order(c.ID.Desc()).Find()
	if err != nil {
		return nil, fmt.Errorf("list eval cases %w", err)
	}
	return slices.Transform(casePOs, casePo2Do), nil
}

func caseDo2Po(caseDO *entity.Case) *model.EvalCase {
	return &model.EvalCase{
		ID:              caseDO.ID,
		DatasetID:       caseDO.DatasetID,
		SpaceID:         caseDO.SpaceID,
		Input:           caseDO.Input,
		Expected:        caseDO.Expected,
		Scorers:         caseDO.Scorers,
		Weight:          caseDO.Weight,
		Source:          int16(caseDO.Source),
		SourceMessageID: caseDO.SourceMessageID,
		Enabled:         caseDO.Enabled,
		Labels:          caseDO.Labels,
	}
}

func casePo2Do(casePO *model.EvalCase) *entity.Case {
	return &entity.Case{
		ID:              casePO.ID,
		DatasetID:       casePO.DatasetID,
		SpaceID:         casePO.SpaceID,
		Input:           casePO.Input,
		Expected:        casePO.Expected,
		Scorers:         casePO.Scorers,
		Weight:          casePO.Weight,
		Source:          entity.CaseSource(casePO.Source),
		SourceMessageID: casePO.SourceMessageID,
		Enabled:         casePO.Enabled,
		Labels:          casePO.Labels,
		CreatedAt:       casePO.CreatedAt,
		UpdatedAt:       casePO.UpdatedAt,
	}
}
