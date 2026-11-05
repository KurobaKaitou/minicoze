package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
)

type CreateDatasetParams struct {
	SpaceID     int64
	AgentID     int64
	Name        string
	Description string
	CreatorID   int64
}

type UpdateDatasetParams struct {
	DatasetID   int64
	Name        string
	Description string
}

type ListDatasetsParams struct {
	SpaceID int64
	AgentID int64
}

type CreateCaseParams struct {
	DatasetID int64
	Input     string
	Expected  *entity.Expectation
	Scorers   []*entity.Scorer
	Weight    int16
	Source    entity.CaseSource
	SourceMsg int64
}

type UpdateCaseParams struct {
	CaseID   int64
	Input    *string
	Expected *entity.Expectation
	Scorers  []*entity.Scorer
	Weight   *int16
	Enabled  *bool
}

type EvalService interface {
	CreateDataset(ctx context.Context, params CreateDatasetParams) (*entity.Dataset, error)
	UpdateDataset(ctx context.Context, params UpdateDatasetParams) (*entity.Dataset, error)
	DeleteDataset(ctx context.Context, datasetID int64) error
	GetDataset(ctx context.Context, datasetID int64) (*entity.Dataset, error)
	ListDatasets(ctx context.Context, params ListDatasetsParams) ([]*entity.Dataset, error)

	CreateCase(ctx context.Context, params CreateCaseParams) (*entity.Case, error)
	UpdateCase(ctx context.Context, params UpdateCaseParams) (*entity.Case, error)
	DeleteCase(ctx context.Context, caseID int64) error
	GetCase(ctx context.Context, caseID int64) (*entity.Case, error)
	ListCases(ctx context.Context, datasetID int64, enabledOnly bool) ([]*entity.Case, error)
}
