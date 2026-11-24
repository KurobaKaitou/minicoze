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
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewDatasetDAO(db *gorm.DB) *DatasetDAO {
	return &DatasetDAO{
		query: query.Use(db),
	}
}

type DatasetDAO struct {
	query *query.Query
}

func (dao *DatasetDAO) GetByID(ctx context.Context, datasetID int64) (*entity.Dataset, error) {
	d := dao.query.EvalDataset
	datasetPO, err := d.WithContext(ctx).Where(d.ID.Eq(datasetID)).First()
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, errorx.New(errno.ErrEvalDatasetNotFoundCode)
		}
		return nil, fmt.Errorf("get eval dataset %d: %w", datasetID, err)
	}
	return datasetPo2Do(datasetPO), nil
}

func (dao *DatasetDAO) Create(ctx context.Context, datasetDO *entity.Dataset) error {
	datasetPO := datasetDo2Po(datasetDO)
	if err := dao.query.EvalDataset.WithContext(ctx).Create(datasetPO); err != nil {
		return fmt.Errorf("create eval dataset: %w", err)
	}
	datasetDO.ID = datasetPO.ID
	datasetDO.CreatedAt = datasetPO.CreatedAt
	datasetDO.UpdatedAt = datasetPO.UpdatedAt
	return nil
}

func (dao *DatasetDAO) Update(ctx context.Context, datasetDO *entity.Dataset) error {
	d := dao.query.EvalDataset
	res, err := d.WithContext(ctx).Where(d.ID.Eq(datasetDO.ID)).
		UpdateSimple(d.Name.Value(datasetDO.Name), d.Description.Value(datasetDO.Description))
	if err != nil {
		return fmt.Errorf("update eval dataset: %w", err)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("update eval dataset %d not found", datasetDO.ID)
	}
	return nil
}

func (dao *DatasetDAO) Delete(ctx context.Context, datasetID int64) error {
	d := dao.query.EvalDataset
	res, err := d.WithContext(ctx).Where(d.ID.Eq(datasetID)).Updates(map[string]interface{}{
		"deleted_at": time.Now().UnixMilli(),
	})
	if err != nil {
		return fmt.Errorf("delete eval dataset: %w", err)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("delete eval dataset %d not found", datasetID)
	}
	return nil
}

func (dao *DatasetDAO) List(ctx context.Context, agentID, spaceID int64) ([]*entity.Dataset, error) {
	d := dao.query.EvalDataset
	q := d.WithContext(ctx).Where(d.SpaceID.Eq(spaceID))
	if agentID > 0 {
		q = q.Where(d.AgentID.Eq(agentID)).Or(d.TargetType.Eq(int16(entity.DatasetTargetWorkflow)))
	}
	datasetPOs, err := q.Order(d.ID.Desc()).Find()
	if err != nil {
		return nil, fmt.Errorf("list eval datasets: %w", err)
	}
	return slices.Transform(datasetPOs, datasetPo2Do), nil
}

func (dao *DatasetDAO) CountCases(ctx context.Context, datasetIDs []int64) (map[int64]int32, error) {
	out := make(map[int64]int32, len(datasetIDs))
	if len(datasetIDs) == 0 {
		return out, nil
	}
	c := dao.query.EvalCase
	var rows []struct {
		DatasetID int64
		Total     int32
	}
	if err := c.WithContext(ctx).Where(c.DatasetID.In(datasetIDs...)).
		Select(c.DatasetID, c.ID.Count().As("total")).
		Group(c.DatasetID).Scan(&rows); err != nil {
		return nil, fmt.Errorf("count eval cases %w", err)
	}
	for _, row := range rows {
		out[row.DatasetID] = row.Total
	}
	return out, nil
}

func datasetDo2Po(datasetDO *entity.Dataset) *model.EvalDataset {
	return &model.EvalDataset{
		ID:           datasetDO.ID,
		SpaceID:      datasetDO.SpaceID,
		AgentID:      datasetDO.AgentID,
		WorkflowID:   datasetDO.WorkflowID,
		TargetType:   int16(datasetDO.TargetType),
		Name:         datasetDO.Name,
		Description:  datasetDO.Description,
		Mode:         int16(datasetDO.Mode),
		KnowledgeIds: slices.Transform(datasetDO.KnowledgeIDs, ptr.Of),
		Retrieval:    datasetDO.Retrieval,
		CreatorID:    datasetDO.CreatorID,
	}
}

func datasetPo2Do(datasetPO *model.EvalDataset) *entity.Dataset {
	return &entity.Dataset{
		ID:           datasetPO.ID,
		SpaceID:      datasetPO.SpaceID,
		AgentID:      datasetPO.AgentID,
		WorkflowID:   datasetPO.WorkflowID,
		TargetType:   entity.DatasetTargetType(datasetPO.TargetType),
		Name:         datasetPO.Name,
		Description:  datasetPO.Description,
		Mode:         entity.DatasetMode(datasetPO.Mode),
		KnowledgeIDs: slices.Transform(datasetPO.KnowledgeIds, ptr.From),
		Retrieval:    datasetPO.Retrieval,
		CreatorID:    datasetPO.CreatorID,
		CreatedAt:    datasetPO.CreatedAt,
		UpdatedAt:    datasetPO.UpdatedAt,
	}
}
