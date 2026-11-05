package repository

import (
	"context"

	entity2 "github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/internal/dal"
	"gorm.io/gorm"
)

func NewDatasetRepo(db *gorm.DB) DatasetRepository {
	return dal.NewDatasetDAO(db)
}

func NewCaseRepo(db *gorm.DB) CaseRepository {
	return dal.NewCaseDAO(db)
}

type DatasetRepository interface {
	GetByID(ctx context.Context, datasetID int64) (*entity2.Dataset, error)
	Create(ctx context.Context, datasetDO *entity2.Dataset) error
	Update(ctx context.Context, datasetDO *entity2.Dataset) error
	Delete(ctx context.Context, datasetID int64) error
	List(ctx context.Context, agentID, spaceID int64) ([]*entity2.Dataset, error)
	CountCases(ctx context.Context, datasetIDs []int64) (map[int64]int32, error)
}

type CaseRepository interface {
	GetByID(ctx context.Context, caseID int64) (*entity2.Case, error)
	Create(ctx context.Context, caseDO *entity2.Case) error
	Update(ctx context.Context, caseDO *entity2.Case) error
	Delete(ctx context.Context, caseID int64) error
	DeleteByDataset(ctx context.Context, datasetID int64) error
	ListByDataset(ctx context.Context, datasetID int64, enabledOnly bool) ([]*entity2.Case, error)
}
