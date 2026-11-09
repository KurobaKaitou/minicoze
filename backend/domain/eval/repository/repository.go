package repository

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/internal/dal"
	"gorm.io/gorm"
)

func NewDatasetRepo(db *gorm.DB) DatasetRepository {
	return dal.NewDatasetDAO(db)
}

func NewCaseRepo(db *gorm.DB) CaseRepository {
	return dal.NewCaseDAO(db)
}

func NewRunRepo(db *gorm.DB) RunRepository {
	return dal.NewRunDAO(db)
}

func NewResultRepo(db *gorm.DB) ResultRepository {
	return dal.NewResultDAO(db)
}

type DatasetRepository interface {
	GetByID(ctx context.Context, datasetID int64) (*entity.Dataset, error)
	Create(ctx context.Context, datasetDO *entity.Dataset) error
	Update(ctx context.Context, datasetDO *entity.Dataset) error
	Delete(ctx context.Context, datasetID int64) error
	List(ctx context.Context, agentID, spaceID int64) ([]*entity.Dataset, error)
	CountCases(ctx context.Context, datasetIDs []int64) (map[int64]int32, error)
}

type CaseRepository interface {
	GetByID(ctx context.Context, caseID int64) (*entity.Case, error)
	Create(ctx context.Context, caseDO *entity.Case) error
	Update(ctx context.Context, caseDO *entity.Case) error
	Delete(ctx context.Context, caseID int64) error
	DeleteByDataset(ctx context.Context, datasetID int64) error
	ListByDataset(ctx context.Context, datasetID int64, enabledOnly bool) ([]*entity.Case, error)
}

type RunRepository interface {
	Create(ctx context.Context, runDO *entity.Run) error
	GetByID(ctx context.Context, runID int64) (*entity.Run, error)
	ListByDataset(ctx context.Context, datasetID int64, limit int) ([]*entity.Run, error)
	StepRunning(ctx context.Context, runID int64) error
	StepProgress(ctx context.Context, runID int64, casePassed, scoreSum, caseTotal int32) error
	Finish(ctx context.Context, runID int64, casePassed, scoreSum, caseTotal int32) error
	Fail(ctx context.Context, runID int64, reason string) error
	Cancel(ctx context.Context, runID int64) error
	MarkInterrupted(ctx context.Context) (int64, error)
	FinishRetrieval(ctx context.Context, runDO *entity.Run) error
}

type ResultRepository interface {
	Create(ctx context.Context, resultDO *entity.Result) error
	ListByRun(ctx context.Context, runID int64) ([]*entity.Result, error)
	ListByRunIDs(ctx context.Context, runIDs []int64) (map[int64][]*entity.Result, error)
}
