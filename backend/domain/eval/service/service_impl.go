package service

import (
	"context"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/repository"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

func NewEvalDomain(ctx context.Context, c *Components) EvalService {
	return &serviceImpl{
		Components: c,
	}
}

type Components struct {
	DatasetRepo repository.DatasetRepository
	CaseRepo    repository.CaseRepository
}

type serviceImpl struct {
	*Components
}

func (s *serviceImpl) CreateDataset(ctx context.Context, params CreateDatasetParams) (*entity.Dataset, error) {
	if params.SpaceID <= 0 {
		return nil, invalidParam("space id is required")
	}
	if params.AgentID <= 0 {
		return nil, invalidParam("agent id is required")
	}
	name := strings.TrimSpace(params.Name)
	if name == "" {
		return nil, invalidParam("name is required")
	}
	datasetDO := &entity.Dataset{
		SpaceID:     params.SpaceID,
		AgentID:     params.AgentID,
		Name:        name,
		Description: params.Description,
		CreatorID:   params.CreatorID,
	}
	if err := s.DatasetRepo.Create(ctx, datasetDO); err != nil {
		return nil, err
	}
	return datasetDO, nil
}

func (s *serviceImpl) UpdateDataset(ctx context.Context, params UpdateDatasetParams) (*entity.Dataset, error) {
	if params.DatasetID <= 0 {
		return nil, invalidParam("dataset id is required")
	}
	datasetDO, err := s.DatasetRepo.GetByID(ctx, params.DatasetID)
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(params.Name)
	if name != "" {
		datasetDO.Name = name
	}
	description := strings.TrimSpace(params.Description)
	if description != "" {
		datasetDO.Description = description
	}
	if err := s.DatasetRepo.Update(ctx, datasetDO); err != nil {
		return nil, err
	}
	return datasetDO, nil
}

func (s *serviceImpl) DeleteDataset(ctx context.Context, datasetID int64) error {
	if datasetID <= 0 {
		return invalidParam("dataset id is required")
	}
	return s.DatasetRepo.Delete(ctx, datasetID)
}

func (s *serviceImpl) GetDataset(ctx context.Context, datasetID int64) (*entity.Dataset, error) {
	if datasetID <= 0 {
		return nil, invalidParam("dataset id is required")
	}
	return s.DatasetRepo.GetByID(ctx, datasetID)
}

func (s *serviceImpl) ListDatasets(ctx context.Context, params ListDatasetsParams) ([]*entity.Dataset, error) {
	if params.SpaceID <= 0 {
		return nil, invalidParam("space id is required")
	}
	datasetDOs, err := s.DatasetRepo.List(ctx, params.AgentID, params.SpaceID)
	if err != nil {
		return nil, err
	}
	if len(datasetDOs) == 0 {
		return datasetDOs, nil
	}
	ids := make([]int64, 0, len(datasetDOs))
	for _, item := range datasetDOs {
		ids = append(ids, item.ID)
	}
	counts, err := s.DatasetRepo.CountCases(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, item := range datasetDOs {
		item.CaseCount = counts[item.ID]
	}
	return datasetDOs, nil
}

func (s *serviceImpl) CreateCase(ctx context.Context, params CreateCaseParams) (*entity.Case, error) {
	if params.DatasetID <= 0 {
		return nil, invalidParam("dataset id is required")
	}
	datasetDO, err := s.DatasetRepo.GetByID(ctx, params.DatasetID)
	if err != nil {
		return nil, errorx.New(errno.ErrEvalDatasetNotFoundCode)
	}
	weight := params.Weight
	if weight <= 0 {
		weight = 1
	}
	source := params.Source
	if source != entity.CaseSourceFeedback {
		source = entity.CaseSourceManual
	}
	caseDO := &entity.Case{
		DatasetID:       params.DatasetID,
		SpaceID:         datasetDO.SpaceID,
		Input:           strings.TrimSpace(params.Input),
		Expected:        params.Expected,
		Scorers:         params.Scorers,
		Weight:          weight,
		Source:          source,
		SourceMessageID: params.SourceMsg,
		Enabled:         true,
	}
	if err := caseDO.Validate(); err != nil {
		return nil, invalidParam(err.Error())
	}
	if err := s.CaseRepo.Create(ctx, caseDO); err != nil {
		return nil, err
	}
	return caseDO, nil
}

func (s *serviceImpl) UpdateCase(ctx context.Context, params UpdateCaseParams) (*entity.Case, error) {
	if params.CaseID <= 0 {
		return nil, invalidParam("case id is required")
	}
	caseDO, err := s.CaseRepo.GetByID(ctx, params.CaseID)
	if err != nil {
		return nil, err
	}
	if params.Input != nil {
		caseDO.Input = *params.Input
	}
	if params.Expected != nil {
		caseDO.Expected = params.Expected
	}
	if params.Scorers != nil {
		caseDO.Scorers = params.Scorers
	}
	if params.Weight != nil {
		caseDO.Weight = *params.Weight
	}
	if params.Enabled != nil {
		caseDO.Enabled = *params.Enabled
	}
	if err := s.CaseRepo.Update(ctx, caseDO); err != nil {
		return nil, err
	}
	return caseDO, nil
}

func (s *serviceImpl) DeleteCase(ctx context.Context, caseID int64) error {
	if caseID <= 0 {
		return invalidParam("case id is required")
	}
	return s.CaseRepo.Delete(ctx, caseID)
}

func (s *serviceImpl) GetCase(ctx context.Context, caseID int64) (*entity.Case, error) {
	if caseID <= 0 {
		return nil, invalidParam("case id is required")
	}
	return s.CaseRepo.GetByID(ctx, caseID)
}

func (s *serviceImpl) ListCases(ctx context.Context, datasetID int64, enabledOnly bool) ([]*entity.Case, error) {
	if datasetID <= 0 {
		return nil, invalidParam("dataset id is required")
	}
	return s.CaseRepo.ListByDataset(ctx, datasetID, enabledOnly)
}

func invalidParam(msg string) error {
	return errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", msg))
}
