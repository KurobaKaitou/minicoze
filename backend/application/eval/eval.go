package eval

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/api/model/eval"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	conversationService "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
	evalService "github.com/KurobaKaitou/minicoze/backend/domain/eval/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC       evalService.EvalService
	UserSVC         userService.UserService
	ConversationSVC conversationService.ConversationService
}

func (s *ApplicationService) ListEvalDatasets(ctx context.Context, req *eval.ListEvalDatasetsRequest) (resp *eval.ListEvalDatasetsResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	datasetDOs, err := s.DomainSVC.ListDatasets(ctx, evalService.ListDatasetsParams{
		SpaceID: req.GetSpaceID(),
		AgentID: req.GetAgentID(),
	})
	if err != nil {
		return nil, err
	}
	return &eval.ListEvalDatasetsResponse{
		Code: 0,
		Data: slices.Transform(datasetDOs, datasetDo2To),
	}, nil
}

func (s *ApplicationService) CreateEvalDataset(ctx context.Context, req *eval.CreateEvalDatasetRequest) (resp *eval.CreateEvalDatasetResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	datasetDO, err := s.DomainSVC.CreateDataset(ctx, evalService.CreateDatasetParams{
		SpaceID:     req.GetSpaceID(),
		AgentID:     req.GetAgentID(),
		Name:        req.GetName(),
		Description: req.GetDescription(),
		CreatorID:   uid,
	})
	if err != nil {
		return nil, err
	}
	return &eval.CreateEvalDatasetResponse{
		Code: 0,
		Data: datasetDo2To(datasetDO),
	}, nil
}

func (s *ApplicationService) UpdateEvalDataset(ctx context.Context, req *eval.UpdateEvalDatasetRequest) (resp *eval.UpdateEvalDatasetResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkDatasetAccess(ctx, req.GetDatasetID(), uid); err != nil {
		return nil, err
	}
	datasetDO, err := s.DomainSVC.UpdateDataset(ctx, evalService.UpdateDatasetParams{
		DatasetID:   req.GetDatasetID(),
		Name:        req.GetName(),
		Description: req.GetDescription(),
	})
	if err != nil {
		return nil, err
	}
	return &eval.UpdateEvalDatasetResponse{
		Code: 0,
		Data: datasetDo2To(datasetDO),
	}, nil
}

func (s *ApplicationService) ListEvalCases(ctx context.Context, req *eval.ListEvalCasesRequest) (resp *eval.ListEvalCasesResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkDatasetAccess(ctx, req.GetDatasetID(), uid); err != nil {
		return nil, err
	}
	caseDOs, err := s.DomainSVC.ListCases(ctx, req.GetDatasetID(), req.GetEnabledOnly())
	if err != nil {
		return nil, err
	}
	return &eval.ListEvalCasesResponse{
		Code: 0,
		Data: slices.Transform(caseDOs, caseDo2To),
	}, nil
}

func (s *ApplicationService) checkDatasetAccess(ctx context.Context, datasetID, uid int64) error {
	datasetDO, err := s.DomainSVC.GetDataset(ctx, datasetID)
	if err != nil {
		return err
	}
	return s.UserSVC.CheckSpaceMembership(ctx, datasetDO.SpaceID, uid)
}

func (s *ApplicationService) checkCaseAccess(ctx context.Context, caseID, uid int64) error {
	caseDO, err := s.DomainSVC.GetCase(ctx, caseID)
	if err != nil {
		return err
	}
	return s.UserSVC.CheckSpaceMembership(ctx, caseDO.SpaceID, uid)
}

func (s *ApplicationService) CreateEvalCase(ctx context.Context, req *eval.CreateEvalCaseRequest) (resp *eval.CreateEvalCaseResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkDatasetAccess(ctx, req.GetDatasetID(), uid); err != nil {
		return nil, err
	}
	caseDO, err := s.DomainSVC.CreateCase(ctx, evalService.CreateCaseParams{
		DatasetID: req.GetDatasetID(),
		Input:     req.GetInput(),
		Expected:  expectationToDO(req.GetExpected()),
		Scorers:   scorersToDO(req.GetScorers()),
		Weight:    req.GetWeight(),
		Source:    entity.CaseSourceManual,
	})
	if err != nil {
		return nil, err
	}
	return &eval.CreateEvalCaseResponse{
		Code: 0,
		Data: caseDo2To(caseDO),
	}, nil

}

func (s *ApplicationService) UpdateEvalCase(ctx context.Context, req *eval.UpdateEvalCaseRequest) (resp *eval.UpdateEvalCaseResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkCaseAccess(ctx, req.GetCaseID(), uid); err != nil {
		return nil, err
	}
	params := evalService.UpdateCaseParams{
		CaseID: req.GetCaseID(),
	}
	if req.Input != nil {
		params.Input = req.Input
	}
	if req.Expected != nil {
		params.Expected = expectationToDO(req.Expected)
	}
	if req.Scorers != nil {
		params.Scorers = scorersToDO(req.Scorers)
		if params.Scorers == nil {
			params.Scorers = []*entity.Scorer{}
		}
	}
	if req.Weight != nil {
		params.Weight = req.Weight
	}
	if req.Enabled != nil {
		params.Enabled = req.Enabled
	}
	caseDO, err := s.DomainSVC.UpdateCase(ctx, params)
	if err != nil {
		return nil, err
	}
	return &eval.UpdateEvalCaseResponse{
		Code: 0,
		Data: caseDo2To(caseDO),
	}, nil
}

func (s *ApplicationService) DeleteEvalCase(ctx context.Context, req *eval.DeleteEvalCaseRequest) (resp *eval.DeleteEvalCaseResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkCaseAccess(ctx, req.GetCaseID(), uid); err != nil {
		return nil, err
	}
	if err := s.DomainSVC.DeleteCase(ctx, req.GetCaseID()); err != nil {
		return nil, err
	}
	return &eval.DeleteEvalCaseResponse{
		Code: 0,
	}, nil
}

func (s *ApplicationService) CreateCaseFromMessage(ctx context.Context, req *eval.CreateCaseFromMessageRequest) (resp *eval.CreateCaseFromMessageResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkDatasetAccess(ctx, req.GetDatasetID(), uid); err != nil {
		return nil, err
	}
	messageDO, err := s.ConversationSVC.GetOwnedMessage(ctx, req.GetMessageID(), uid)
	if err != nil {
		return nil, err
	}
	messages, err := s.ConversationSVC.ListMessagesByRunIDs(ctx, messageDO.ConversationID, uid, []int64{messageDO.RunID})
	if err != nil {
		return nil, err
	}
	input := pickQuestion(messages)
	if input == "" {
		return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "the message has no user question in its run"))
	}
	caseDO, err := s.DomainSVC.CreateCase(ctx, evalService.CreateCaseParams{
		DatasetID: req.GetDatasetID(),
		Input:     input,
		Source:    entity.CaseSourceFeedback,
		SourceMsg: messageDO.ID,
	})
	if err != nil {
		return nil, err
	}
	return &eval.CreateCaseFromMessageResponse{
		Code: 0,
		Data: caseDo2To(caseDO),
	}, nil
}

func (s *ApplicationService) DeleteEvalDataset(ctx context.Context, req *eval.DeleteEvalDatasetRequest) (resp *eval.DeleteEvalDatasetResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkDatasetAccess(ctx, req.GetDatasetID(), uid); err != nil {
		return nil, err
	}
	if err := s.DomainSVC.DeleteDataset(ctx, req.GetDatasetID()); err != nil {
		return nil, err
	}
	return &eval.DeleteEvalDatasetResponse{
		Code: 0,
	}, nil
}

func pickQuestion(messages []*conversationEntity.Message) string {
	for _, m := range messages {
		if m.Role == conversationEntity.MessageRoleUser && m.MessageType == conversationEntity.MessageTypeQuestion {
			return m.Content
		}
	}
	return ""
}

func datasetDo2To(datasetDO *entity.Dataset) *eval.EvalDataset {
	datasetTO := &eval.EvalDataset{
		ID:        datasetDO.ID,
		SpaceID:   datasetDO.SpaceID,
		AgentID:   datasetDO.AgentID,
		Name:      datasetDO.Name,
		CreatedAt: datasetDO.CreatedAt,
		UpdatedAt: datasetDO.UpdatedAt,
	}
	if datasetDO.Description != "" {
		datasetTO.Description = &datasetDO.Description
	}
	if datasetDO.CaseCount > 0 {
		datasetTO.CaseCount = &datasetDO.CaseCount
	}
	return datasetTO
}

func caseDo2To(caseDO *entity.Case) *eval.EvalCase {
	source := int16(caseDO.Source)
	caseTO := &eval.EvalCase{
		ID:        caseDO.ID,
		DatasetID: caseDO.DatasetID,
		Input:     caseDO.Input,
		Expected:  expectationToTo(caseDO.Expected),
		Scorers:   scorersToTo(caseDO.Scorers),
		Weight:    &caseDO.Weight,
		Source:    &source,
		Enabled:   &caseDO.Enabled,
		CreatedAt: caseDO.CreatedAt,
		UpdatedAt: caseDO.UpdatedAt,
	}
	if caseDO.SourceMessageID > 0 {
		caseTO.SourceMessageID = &caseDO.SourceMessageID
	}
	return caseTO
}

func expectationToTo(e *entity.Expectation) *eval.EvalExpectation {
	if e == nil {
		return nil
	}
	return &eval.EvalExpectation{Keywords: e.Keywords, MustNot: e.MustNot, Points: e.Points}
}

func expectationToDO(e *eval.EvalExpectation) *entity.Expectation {
	if e == nil {
		return nil
	}
	return &entity.Expectation{Keywords: e.Keywords, MustNot: e.MustNot, Points: e.Points}
}

func scorersToTo(list []*entity.Scorer) []*eval.EvalScorer {
	out := make([]*eval.EvalScorer, 0, len(list))
	for _, item := range list {
		if item == nil {
			continue
		}
		scorer := &eval.EvalScorer{Type: string(item.Type), All: item.All}
		if item.MinRatio != nil {
			ratio := *item.MinRatio
			scorer.MinRatio = &ratio
		}
		if item.Pattern != "" {
			pattern := item.Pattern
			scorer.Pattern = &pattern
		}
		if item.Schema != "" {
			schema := item.Schema
			scorer.Schema = &schema
		}
		if item.ModelID > 0 {
			modelID := item.ModelID
			scorer.ModelID = &modelID
		}
		if item.Threshold > 0 {
			threshold := item.Threshold
			scorer.Threshold = &threshold
		}
		if item.Rubric != "" {
			rubric := item.Rubric
			scorer.Rubric = &rubric
		}
		out = append(out, scorer)
	}
	return out
}

func scorersToDO(list []*eval.EvalScorer) []*entity.Scorer {
	out := make([]*entity.Scorer, 0, len(list))
	for _, item := range list {
		if item == nil {
			continue
		}
		scorer := &entity.Scorer{
			Type:      entity.ScorerType(item.GetType()),
			All:       item.All,
			Pattern:   item.GetPattern(),
			Schema:    item.GetSchema(),
			ModelID:   item.GetModelID(),
			Threshold: item.GetThreshold(),
			Rubric:    item.GetRubric(),
		}
		if item.MinRatio != nil {
			ratio := *item.MinRatio
			scorer.MinRatio = &ratio
		}
		out = append(out, scorer)
	}
	return out
}
