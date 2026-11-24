package service

import (
	"context"
	"strings"
	"time"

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
	RunRepo     repository.RunRepository
	ResultRepo  repository.ResultRepository
	Judge       JudgeClient
}

type serviceImpl struct {
	*Components
}

func (s *serviceImpl) CreateDataset(ctx context.Context, params CreateDatasetParams) (*entity.Dataset, error) {
	if params.SpaceID <= 0 {
		return nil, invalidParam("space id is required")
	}
	name := strings.TrimSpace(params.Name)
	if name == "" {
		return nil, invalidParam("name is required")
	}
	targetType := entity.DatasetTargetType(params.TargetType)
	if targetType != entity.DatasetTargetWorkflow {
		targetType = entity.DatasetTargetAgent
	}
	if targetType == entity.DatasetTargetWorkflow {
		if params.WorkflowID <= 0 {
			return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "workflow_id is required when target_type = 2"))
		}
	} else if params.AgentID <= 0 {
		return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "agent_id is required when target_type = 1"))
	}
	mode := entity.DatasetMode(params.Mode)
	if mode != entity.DatasetModeRetrieval {
		mode = entity.DatasetModeChat
	}
	knowledgeIDs, retrieval := params.KnowledgeIDs, params.Retrieval
	if mode == entity.DatasetModeChat {
		knowledgeIDs, retrieval = nil, nil
	} else if len(knowledgeIDs) == 0 {
		return nil, invalidParam("retrieval dataset requires knowledge_ids")
	}
	if mode == entity.DatasetModeRetrieval {
		if retrieval == nil {
			retrieval = &entity.RetrievalConfig{}
		}
		if retrieval.TopK <= 0 {
			retrieval.TopK = 10
		}
		if retrieval.K <= 0 {
			retrieval.K = 5
		}
		if retrieval.MinRerank <= 0 {
			retrieval.MinRerank = 0.3
		}
	}
	datasetDO := &entity.Dataset{
		SpaceID:      params.SpaceID,
		AgentID:      params.AgentID,
		TargetType:   targetType,
		WorkflowID:   params.WorkflowID,
		Name:         name,
		Description:  params.Description,
		Mode:         mode,
		KnowledgeIDs: knowledgeIDs,
		Retrieval:    retrieval,
		CreatorID:    params.CreatorID,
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
		Labels:          params.Labels,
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
	if params.Labels != nil {
		caseDO.Labels = params.Labels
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

func (s *serviceImpl) CreateRun(ctx context.Context, params CreateRunParams) (*entity.Run, error) {
	if params.DatasetID <= 0 {
		return nil, invalidParam("dataset id is required")
	}
	mode := entity.DatasetMode(params.Mode)
	if mode != entity.DatasetModeRetrieval {
		mode = entity.DatasetModeChat
		if params.VersionID <= 0 {
			return nil, invalidParam("dataset id and version id is required")
		}
	}
	runDO := &entity.Run{
		SpaceID:      params.SpaceID,
		DatasetID:    params.DatasetID,
		AgentID:      params.AgentID,
		VersionID:    params.VersionID,
		WorkflowID:   params.WorkflowID,
		TargetType:   entity.DatasetTargetType(params.TargetType),
		Version:      params.Version,
		Status:       entity.RunStatusPending,
		JudgeModelID: params.JudgeModelID,
		Config:       params.Config,
		CaseTotal:    params.CaseTotal,
		Mode:         mode,
		MetricK:      params.MetricK,
		CreatorID:    params.CreatorID,
	}
	if err := s.RunRepo.Create(ctx, runDO); err != nil {
		return nil, err
	}
	return runDO, nil
}

func (s *serviceImpl) GetRun(ctx context.Context, runID int64) (*entity.Run, error) {
	if runID <= 0 {
		return nil, invalidParam("run id is required")
	}
	return s.RunRepo.GetByID(ctx, runID)
}

func (s *serviceImpl) ListRuns(ctx context.Context, datasetID int64, limit int) ([]*entity.Run, error) {
	if datasetID <= 0 {
		return nil, invalidParam("dataset id is required")
	}
	return s.RunRepo.ListByDataset(ctx, datasetID, limit)
}

func (s *serviceImpl) StepRunRunning(ctx context.Context, runID int64) error {
	if runID <= 0 {
		return invalidParam("run id is required")
	}
	return s.RunRepo.StepRunning(ctx, runID)
}

func (s *serviceImpl) StepRunProgress(ctx context.Context, runID int64, casePassed, scoreSum, caseTotal int32) error {
	if runID <= 0 {
		return invalidParam("run id is required")
	}
	return s.RunRepo.StepProgress(ctx, runID, casePassed, scoreSum, caseTotal)
}

func (s *serviceImpl) FinishRun(ctx context.Context, runID int64, casePassed, scoreSum, caseTotal int32) error {
	if runID <= 0 {
		return invalidParam("run id is required")
	}
	return s.RunRepo.Finish(ctx, runID, casePassed, scoreSum, caseTotal)
}

func (s *serviceImpl) FailRun(ctx context.Context, runID int64, reason string) error {
	if runID <= 0 {
		return invalidParam("run id is required")
	}
	return s.RunRepo.Fail(ctx, runID, reason)
}

func (s *serviceImpl) CancelRun(ctx context.Context, runID int64) error {
	if runID <= 0 {
		return invalidParam("run id is required")
	}
	return s.RunRepo.Cancel(ctx, runID)
}

func (s *serviceImpl) MarkInterruptedRuns(ctx context.Context) (int64, error) {
	return s.RunRepo.MarkInterrupted(ctx)
}

func (s *serviceImpl) CreateResult(ctx context.Context, resultDO *entity.Result) error {
	return s.ResultRepo.Create(ctx, resultDO)
}

func (s *serviceImpl) ListResults(ctx context.Context, runID int64) ([]*entity.Result, error) {
	if runID <= 0 {
		return nil, invalidParam("run id is required")
	}
	return s.ResultRepo.ListByRun(ctx, runID)
}

func (s *serviceImpl) ScoreOutput(ctx context.Context, params ScoreOutputParams) (ScoreOutcome, error) {
	cv, err := runScorers(ctx, params.Scorers, scoreInput{
		question:            params.Question,
		answer:              params.Answer,
		expected:            params.Expected,
		defaultJudgeModelID: params.DefaultJudgeModelID,
	}, s.Judge)
	if err != nil {
		return ScoreOutcome{}, err
	}
	return ScoreOutcome{Score: cv.score, Pass: cv.pass, Reason: cv.reason}, nil
}

func (s *serviceImpl) ListResultsByRuns(ctx context.Context, runIDs []int64) (map[int64][]*entity.Result, error) {
	if len(runIDs) == 0 {
		return map[int64][]*entity.Result{}, nil
	}
	return s.ResultRepo.ListByRunIDs(ctx, runIDs)
}

func (s *serviceImpl) FinishRetrievalRun(ctx context.Context, runID int64, params FinishRetrievalParams) error {
	if runID <= 0 {
		return invalidParam("run id is required")
	}
	runDO, err := s.RunRepo.GetByID(ctx, runID)
	if err != nil {
		return err
	}
	now := time.Now().UnixMilli()
	runDO.Status = entity.RunStatusCompleted
	runDO.CaseTotal = params.LabeledTotal
	runDO.CasePassed = params.MetricHit
	runDO.ScoreSum = params.ScoreSum
	runDO.MetricHit = params.MetricHit
	runDO.MrrSum = params.MrrSum
	runDO.RecallHitsSum = params.RecallHitsSum
	runDO.RecallTotalSum = params.RecallTotalSum
	runDO.NDCGSum = params.NDCGSum
	runDO.CompletedAt = now
	runDO.UpdatedAt = now
	return s.RunRepo.FinishRetrieval(ctx, runDO)
}

func invalidParam(msg string) error {
	return errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", msg))
}
