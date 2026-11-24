package eval

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/api/model/chat"
	"github.com/KurobaKaitou/minicoze/backend/api/model/eval"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	chatApp "github.com/KurobaKaitou/minicoze/backend/application/chat"
	agentEntity "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/entity"
	agentService "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	conversationService "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
	evalService "github.com/KurobaKaitou/minicoze/backend/domain/eval/service"
	knowledgeService "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/service"
	modelEntity "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	modelmgrService "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	workflowEntity "github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	workflowService "github.com/KurobaKaitou/minicoze/backend/domain/workflow/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/conv"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC       evalService.EvalService
	ModelSVC        modelmgrService.ModelService
	UserSVC         userService.UserService
	ConversationSVC conversationService.ConversationService
	AgentSVC        agentService.SingleAgentService
	ChatSVC         *chatApp.ApplicationService
	KnowledgeSVC    knowledgeService.KnowledgeService
	WorkflowSVC     workflowService.WorkflowService
}

const (
	changeBothPassed int16 = 1
	changeImproved   int16 = 2
	changeRegressed  int16 = 3
	changeBothFailed int16 = 4
	changeBaseOnly   int16 = 5
	changeTargetOnly int16 = 6
)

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
	knowledgeIDs := make([]int64, 0, len(req.GetKnowledgeIds()))
	for _, s := range req.GetKnowledgeIds() {
		id, parseErr := strconv.ParseInt(strings.TrimSpace(s), 10, 64)
		if parseErr != nil || id <= 0 {
			return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "knowledge_ids contains invalid id"))
		}
		knowledgeIDs = append(knowledgeIDs, id)
	}
	datasetDO, err := s.DomainSVC.CreateDataset(ctx, evalService.CreateDatasetParams{
		SpaceID:      req.GetSpaceID(),
		AgentID:      req.GetAgentID(),
		TargetType:   req.GetTargetType(),
		WorkflowID:   req.GetWorkflowID(),
		Name:         req.GetName(),
		Description:  req.GetDescription(),
		Mode:         req.GetMode(),
		KnowledgeIDs: knowledgeIDs,
		Retrieval:    retrieveConfigTo2Do(req.GetRetrieval()),
		CreatorID:    uid,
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
		Labels:    labelsToDO(req.GetLabels()),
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
	if req.Labels != nil {
		params.Labels = labelsToDO(req.Labels)
		if params.Labels == nil {
			params.Labels = []*entity.ChunkLabel{}
		}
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

func (s *ApplicationService) CreateEvalRun(ctx context.Context, req *eval.CreateEvalRunRequest) (resp *eval.CreateEvalRunResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	datasetDO, err := s.DomainSVC.GetDataset(ctx, req.GetDatasetID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, datasetDO.SpaceID, uid); err != nil {
		return nil, err
	}

	var (
		draftDO    *agentEntity.AgentDraft
		agentID    int64
		workflowID int64
		versionID  int64
		versionLbl string
	)
	if datasetDO.TargetType == entity.DatasetTargetWorkflow {
		workflowID = datasetDO.WorkflowID
		if workflowID <= 0 {
			return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "dataset workflow_id is empty"))
		}
		_, versionDO, getErr := s.WorkflowSVC.GetPublishedVersion(ctx, workflowID)
		if getErr != nil {
			return nil, getErr
		}
		if versionDO == nil {
			return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "workflow has no published version; publish it before evaluating"))
		}
		versionID = versionDO.CommitID
		versionLbl = versionDO.Version
	} else {
		runDraft, versionInfo, runErr := s.AgentSVC.GetRunnableVersion(ctx, datasetDO.AgentID, req.GetVersionID(), uid)
		if runErr != nil {
			return nil, runErr
		}
		draftDO = runDraft
		agentID = datasetDO.AgentID
		versionID = req.GetVersionID()
		versionLbl = versionLabel(versionInfo)
	}
	cases, err := s.DomainSVC.ListCases(ctx, datasetDO.ID, true)
	if err != nil {
		return nil, err
	}
	if len(cases) == 0 {
		return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "dataset has no enabled case"))
	}
	if err := s.validateJudgeModels(ctx, req.GetJudgeModelID(), cases); err != nil {
		return nil, err
	}
	runDO, err := s.DomainSVC.CreateRun(ctx, evalService.CreateRunParams{
		SpaceID:      datasetDO.SpaceID,
		DatasetID:    datasetDO.ID,
		AgentID:      agentID,
		TargetType:   int16(datasetDO.TargetType),
		WorkflowID:   workflowID,
		VersionID:    versionID,
		Version:      versionLbl,
		JudgeModelID: req.GetJudgeModelID(),
		Config:       buildRunConfig(cases),
		CaseTotal:    int32(len(cases)),
		CreatorID:    uid,
	})
	if err != nil {
		return nil, err
	}
	go s.executeRun(context.WithoutCancel(ctx), runDO.ID, draftDO)
	return &eval.CreateEvalRunResponse{
		Code: 0,
		Data: runDo2To(runDO),
	}, nil
}

func (s *ApplicationService) executeRun(ctx context.Context, runID int64, draftDO *agentEntity.AgentDraft) {
	runDO, err := s.DomainSVC.GetRun(ctx, runID)
	if err != nil {
		logs.CtxWarnf(ctx, "[eval] run %d load failed: %v", runID, err)
		return
	}
	cases, err := s.DomainSVC.ListCases(ctx, runDO.DatasetID, true)
	if err != nil {
		if failErr := s.DomainSVC.FailRun(ctx, runID, truncateReason(err.Error())); failErr != nil {
			logs.CtxWarnf(ctx, "[eval] run %d mark fail: %v", runID, failErr)
		}
		return
	}
	if err := s.DomainSVC.StepRunRunning(ctx, runID); err != nil {
		logs.CtxWarnf(ctx, "[eval] run %d mark running: %v", runID, err)
		return
	}
	var passed, scoreSum int32
	for _, caseDO := range cases {
		currentDO, getErr := s.DomainSVC.GetRun(ctx, runID)
		if getErr != nil {
			logs.CtxWarnf(ctx, "[eval] run %d reload fail: %v", runID, getErr)
			return
		}
		if currentDO.Status == entity.RunStatusCancelled {
			logs.CtxWarnf(ctx, "[eval] run %d canceled,stop at case %d", runID, caseDO.ID)
			return
		}
		resultDO, caseErr := s.runOneCase(ctx, currentDO, caseDO, draftDO)
		if caseErr != nil {
			logs.CtxWarnf(ctx, "[eval] run %d case %d execute failed: %v", runID, caseDO.ID, caseErr)
			continue
		}
		if resultDO.Status == int16(entity.ResultStatusPassed) {
			passed++
		}
		scoreSum += int32(resultDO.Score)
		if err := s.DomainSVC.StepRunProgress(ctx, runID, passed, scoreSum, currentDO.CaseTotal); err != nil {
			logs.CtxWarnf(ctx, "[eval] run %d flush progress: %v", runID, err)
		}
	}
	if err := s.DomainSVC.FinishRun(ctx, runID, passed, scoreSum, runDO.CaseTotal); err != nil {
		logs.CtxWarnf(ctx, "[eval] run %d mark finished: %v", runID, err)
	}
}

func (s *ApplicationService) runOneCase(ctx context.Context, runDO *entity.Run, caseDO *entity.Case, draftDO *agentEntity.AgentDraft) (*entity.Result, error) {
	if runDO.TargetType == entity.DatasetTargetWorkflow {
		return s.runOneCaseWorkflow(ctx, runDO, caseDO)
	}
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	startAt := time.Now()

	convDO, err := s.ConversationSVC.CreateConversation(ctx, conversationService.CreateConversationParams{
		CreatorID: runDO.CreatorID,
		ModelID:   draftModelID(draftDO),
		Name:      fmt.Sprintf("[eval] run %d / case %d", runDO.ID, caseDO.ID),
		AgentID:   runDO.AgentID,
	})
	if err != nil {
		return nil, fmt.Errorf("create eval conversation: %w", err)
	}
	var (
		answer    string
		chatRunID int64
	)
	send := func(event string, data any) error {
		payload, ok := data.(map[string]any)
		if !ok {
			return nil
		}
		switch event {
		case chatApp.EventMessageCompleted:
			if content, ok := payload["content"].(string); ok {
				answer = content
			}
		case chatApp.EventChatCompleted:
			if raw, ok := payload["run_id"].(string); ok {
				if id, convErr := strconv.ParseInt(raw, 10, 64); convErr == nil {
					chatRunID = id
				}
			}
		}
		return nil
	}
	_, chatErr := s.ChatSVC.StreamChat(ctx, &chat.StreamChatRequest{
		ConversationID: ptr.Of(convDO.ID),
		Content:        caseDO.Input,
		AgentID:        ptr.Of(runDO.AgentID),
		DraftMode:      ptr.Of(false),
		VersionID:      ptr.Of(runDO.VersionID),
	}, send)

	resultDO := &entity.Result{
		RunID:     runDO.ID,
		CaseID:    caseDO.ID,
		Output:    answer,
		ChatRunID: chatRunID,
		LatencyMs: time.Since(startAt).Milliseconds(),
	}

	if chatRunID > 0 {
		if chatRunDO, runErr := s.ChatSVC.ConversationSVC.GetOwnedRun(ctx, chatRunID, uid); runErr == nil && chatRunDO != nil {
			resultDO.Cost = chatRunDO.Cost
			if chatRunDO.Usage != nil {
				resultDO.PromptTokens = chatRunDO.Usage.InputTokens
				resultDO.CompletionTokens = chatRunDO.Usage.OutputTokens
			}
		}
	}

	switch {
	case chatErr != nil:
		resultDO.Status = int16(entity.ResultStatusError)
		resultDO.Reason = truncateReason(chatErr.Error())
	case answer == "":
		resultDO.Status = int16(entity.ResultStatusError)
		resultDO.Reason = "empty answer"
	default:
		s.scoreResult(ctx, resultDO, runDO, caseDO, answer)
	}
	if err = s.DomainSVC.CreateResult(ctx, resultDO); err != nil {
		return nil, err
	}
	return resultDO, nil
}

func (s *ApplicationService) runOneCaseWorkflow(ctx context.Context, runDO *entity.Run, caseDO *entity.Case) (*entity.Result, error) {
	startAt := time.Now()
	resultDO := &entity.Result{RunID: runDO.ID, CaseID: caseDO.ID}

	input, parseErr := parseWorkflowCaseInput(caseDO.Input)
	if parseErr != nil {
		resultDO.Status = int16(entity.ResultStatusError)
		resultDO.Reason = truncateReason(parseErr.Error())
		resultDO.LatencyMs = time.Since(startAt).Milliseconds()
		if err := s.DomainSVC.CreateResult(ctx, resultDO); err != nil {
			return nil, err
		}
		return resultDO, nil
	}

	runResult, runErr := s.WorkflowSVC.RunWorkflowSync(ctx, workflowService.RunWorkflowSyncParams{
		WorkflowID: runDO.WorkflowID,
		CommitID:   runDO.VersionID,
		CreatorID:  runDO.CreatorID,
		Kind:       workflowEntity.ExecutionKindEval,
		Input:      input,
	})
	resultDO.LatencyMs = time.Since(startAt).Milliseconds()
	if runResult != nil && runResult.Execution != nil {
		resultDO.WorkflowExecutionID = runResult.Execution.ID
	}

	var answer string
	if runResult != nil {
		answer = workflowAnswerOf(runResult.Output)
	}
	resultDO.Output = answer

	switch {
	case runErr != nil:
		resultDO.Status = int16(entity.ResultStatusError)
		resultDO.Reason = truncateReason(runErr.Error())
	case answer == "" || answer == "{}":
		resultDO.Status = int16(entity.ResultStatusError)
		resultDO.Reason = "empty workflow output"
	default:
		s.scoreResult(ctx, resultDO, runDO, caseDO, answer)
	}
	if err := s.DomainSVC.CreateResult(ctx, resultDO); err != nil {
		return nil, err
	}
	return resultDO, nil
}

func (s *ApplicationService) scoreResult(ctx context.Context, resultDO *entity.Result, runDO *entity.Run, caseDO *entity.Case, answer string) {
	scorers, expected := runCaseJudgement(runDO, caseDO)
	if len(scorers) == 0 {
		resultDO.Status = int16(entity.ResultStatusPassed)
		resultDO.Reason = "未配置判分器"
		return
	}
	cv, err := s.DomainSVC.ScoreOutput(ctx, evalService.ScoreOutputParams{
		Scorers:             scorers,
		Question:            caseDO.Input,
		Answer:              answer,
		Expected:            expected,
		DefaultJudgeModelID: runDO.JudgeModelID,
	})
	if err != nil {
		resultDO.Status = int16(entity.ResultStatusError)
		resultDO.Reason = truncateReason(err.Error())
		return
	}
	resultDO.Score = int16(cv.Score)
	resultDO.Reason = truncateReason(cv.Reason)
	if cv.Pass {
		resultDO.Status = int16(entity.ResultStatusPassed)
	} else {
		resultDO.Status = int16(entity.ResultStatusFailed)
	}
}

func parseWorkflowCaseInput(raw string) (map[string]any, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "null" {
		return map[string]any{}, nil
	}
	var input map[string]any
	if err := json.Unmarshal([]byte(trimmed), &input); err != nil {
		return nil, fmt.Errorf("workflow case input must be a JSON object: %w", err)
	}
	if input == nil {
		return map[string]any{}, nil
	}
	return input, nil
}

func workflowAnswerOf(output map[string]any) string {
	if len(output) == 0 {
		return ""
	}
	raw, err := json.Marshal(output)
	if err != nil {
		return ""
	}
	return string(raw)
}

func runCaseJudgement(runDO *entity.Run, caseDO *entity.Case) ([]*entity.Scorer, *entity.Expectation) {
	if runDO.Config != nil {
		for _, configCase := range runDO.Config.Cases {
			if configCase != nil && configCase.CaseID == caseDO.ID {
				return configCase.Scorers, configCase.Expected
			}
		}
	}
	return caseDO.Scorers, caseDO.Expected
}

func (s *ApplicationService) validateJudgeModels(ctx context.Context, runJudgeModelID int64, cases []*entity.Case) error {
	need := make(map[int64]struct{})
	for _, caseDO := range cases {
		for _, sc := range caseDO.Scorers {
			if sc == nil || sc.Type != entity.ScorerLLMJudge {
				continue
			}
			modelID := sc.ModelID
			if modelID <= 0 {
				modelID = runJudgeModelID
			}
			if modelID == 0 {
				return errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", fmt.Sprintf("llm_judge of case %d scorer not specified judge model", caseDO.ID)))
			}
			need[modelID] = struct{}{}
		}
	}
	for modelID := range need {
		modelDO, err := s.ModelSVC.GetModel(ctx, modelID)
		if err != nil {
			return errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", fmt.Sprintf("judge model %d not found", modelID)))
		}
		if modelDO.Type != modelEntity.ModelTypeLLM {
			return errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", fmt.Sprintf("judge model %d not an LLM type", modelID)))
		}
		if modelDO.Status != modelEntity.ModelStatusEnabled {
			return errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", fmt.Sprintf("judge model %d is disabled", modelID)))
		}
	}
	return nil
}

func (s *ApplicationService) ListEvalRuns(ctx context.Context, req *eval.ListEvalRunsRequest) (resp *eval.ListEvalRunsResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkDatasetAccess(ctx, req.GetDatasetID(), uid); err != nil {
		return nil, err
	}
	runDOs, err := s.DomainSVC.ListRuns(ctx, req.GetDatasetID(), int(req.GetLimit()))
	if err != nil {
		return nil, err
	}
	return &eval.ListEvalRunsResponse{
		Code: 0,
		Data: slices.Transform(runDOs, runDo2To),
	}, nil
}

func (s *ApplicationService) GetEvalRun(ctx context.Context, req *eval.GetEvalRunRequest) (resp *eval.GetEvalRunResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	runDO, err := s.DomainSVC.GetRun(ctx, req.GetRunID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, runDO.SpaceID, uid); err != nil {
		return nil, err
	}
	resultDOs, err := s.DomainSVC.ListResults(ctx, runDO.ID)
	if err != nil {
		return nil, err
	}
	caseDOs, err := s.DomainSVC.ListCases(ctx, runDO.DatasetID, false)
	if err != nil {
		return nil, err
	}
	caseInputMap := slices.ToMap(caseDOs, func(caseDO *entity.Case) (int64, string) {
		return caseDO.ID, caseDO.Input
	})
	for _, resultDO := range resultDOs {
		if input, ok := caseInputMap[resultDO.CaseID]; ok {
			resultDO.CaseInput = input
		}
	}
	return &eval.GetEvalRunResponse{
		Code: 0,
		Data: &eval.EvalRunDetail{
			Run:     runDo2To(runDO),
			Results: slices.Transform(resultDOs, resultDo2To),
		},
	}, nil
}

func (s *ApplicationService) CancelEvalRun(ctx context.Context, req *eval.CancelEvalRunRequest) (resp *eval.CancelEvalRunResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	runDO, err := s.DomainSVC.GetRun(ctx, req.GetRunID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, runDO.SpaceID, uid); err != nil {
		return nil, err
	}
	if runDO.Finished() {
		return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "run already finished"))
	}
	if err := s.DomainSVC.CancelRun(ctx, runDO.ID); err != nil {
		return nil, err
	}
	cancelledDO, err := s.DomainSVC.GetRun(ctx, runDO.ID)
	if err != nil {
		return nil, err
	}
	return &eval.CancelEvalRunResponse{
		Code: 0,
		Data: runDo2To(cancelledDO),
	}, nil
}

func (s *ApplicationService) ListEvalVersions(ctx context.Context, req *eval.ListEvalVersionsRequest) (resp *eval.ListEvalVersionsResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	versionsInfo, err := s.AgentSVC.ListVersions(ctx, req.GetAgentID(), uid)
	if err != nil {
		return nil, err
	}
	return &eval.ListEvalVersionsResponse{
		Code: 0,
		Data: slices.Transform(versionsInfo, versionInfo2To),
	}, nil
}

func (s *ApplicationService) CompareEvalRuns(ctx context.Context, req *eval.CompareEvalRunsRequest) (resp *eval.CompareEvalRunsResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	baseRunDO, err := s.DomainSVC.GetRun(ctx, req.GetBaseRunID())
	if err != nil {
		return nil, err
	}
	targetRunDO, err := s.DomainSVC.GetRun(ctx, req.GetTargetRunID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, baseRunDO.SpaceID, uid); err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, targetRunDO.SpaceID, uid); err != nil {
		return nil, err
	}
	if baseRunDO.DatasetID != targetRunDO.DatasetID {
		return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "runs belong to different dataset"))
	}
	resultMap, err := s.DomainSVC.ListResultsByRuns(ctx, []int64{baseRunDO.ID, targetRunDO.ID})
	if err != nil {
		return nil, err
	}
	baseResults := indexResultByCase(resultMap[baseRunDO.ID])
	targetResults := indexResultByCase(resultMap[targetRunDO.ID])

	caseDOs, err := s.DomainSVC.ListCases(ctx, baseRunDO.DatasetID, false)
	if err != nil {
		return nil, err
	}

	caseInputMap := slices.ToMap(caseDOs, func(caseDO *entity.Case) (int64, string) {
		return caseDO.ID, caseDO.Input
	})

	counts := &eval.EvalRunCompareCounts{}
	cases := make([]*eval.EvalRunCompareCase, 0, len(baseResults)+len(targetResults))

	for _, caseID := range unionCaseIDs(baseResults, targetResults) {
		baseResultDO, targetResultDO := baseResults[caseID], targetResults[caseID]
		change, scoreDelta := classifyChange(baseResultDO, targetResultDO)
		countChange(counts, change)
		compareCase := &eval.EvalRunCompareCase{
			CaseID: caseID,
			Change: change,
		}
		if input, ok := caseInputMap[caseID]; ok && input != "" {
			compareCase.CaseInput = &input
		}
		if scoreDelta != nil {
			compareCase.ScoreDelta = scoreDelta
		}
		if baseResultDO != nil {
			compareCase.Base = resultDo2To(baseResultDO)
		}
		if targetResultDO != nil {
			compareCase.Target = resultDo2To(targetResultDO)
		}
		cases = append(cases, compareCase)
	}

	baseSide := compareSide2To(baseRunDO, resultMap[baseRunDO.ID])
	targetSide := compareSide2To(targetRunDO, resultMap[targetRunDO.ID])
	return &eval.CompareEvalRunsResponse{
		Code: 0,
		Data: &eval.EvalRunCompare{
			Base:   baseSide,
			Target: targetSide,
			Delta: &eval.EvalRunCompareDelta{
				PassRateDelta:  ptr.Of(targetSide.GetPassRate() - baseSide.GetPassRate()),
				AvgScoreDelta:  ptr.Of(targetSide.GetAvgScore() - baseSide.GetAvgScore()),
				CostDelta:      ptr.Of(targetSide.GetTotalCost() - baseSide.GetTotalCost()),
				LatencyDeltaMs: ptr.Of(targetSide.GetTotalLatencyMs() - baseSide.GetTotalLatencyMs()),
			},
			Counts: counts,
			Cases:  cases,
		},
	}, nil
}

// indexResultByCase 使用 caseID 作为 KEY 映射结果集
func indexResultByCase(list []*entity.Result) map[int64]*entity.Result {
	return slices.ToMap(list, func(resultDO *entity.Result) (int64, *entity.Result) {
		return resultDO.CaseID, resultDO
	})
}

func unionCaseIDs(base, target map[int64]*entity.Result) []int64 {
	seen := make(map[int64]struct{}, len(base)+len(target))
	for caseID := range base {
		seen[caseID] = struct{}{}
	}
	for caseID := range target {
		seen[caseID] = struct{}{}
	}
	ids := make([]int64, 0, len(seen))
	for caseID := range seen {
		ids = append(ids, caseID)
	}
	sort.Slice(ids, func(i, j int) bool {
		return ids[i] < ids[j]
	})
	return ids
}

func classifyChange(base, target *entity.Result) (int16, *int16) {
	switch {
	case base == nil:
		return changeTargetOnly, nil
	case target == nil:
		return changeBaseOnly, nil
	}
	basePassed := base.Status == int16(entity.ResultStatusPassed)
	targetPassed := target.Status == int16(entity.ResultStatusPassed)
	delta := target.Score - base.Score
	switch {
	case basePassed && targetPassed:
		return changeBothPassed, &delta
	case !basePassed && targetPassed:
		return changeImproved, &delta
	case basePassed && !targetPassed:
		return changeRegressed, &delta
	default:
		return changeBothFailed, &delta
	}
}

func countChange(counts *eval.EvalRunCompareCounts, change int16) {
	switch change {
	case changeBothPassed:
		counts.BothPassed++
	case changeImproved:
		counts.Improved++
	case changeRegressed:
		counts.Regressed++
	case changeBothFailed:
		counts.BothFailed++
	case changeBaseOnly:
		counts.BaseOnly++
	case changeTargetOnly:
		counts.TargetOnly++
	}
}

func compareSide2To(runDO *entity.Run, results []*entity.Result) *eval.EvalRunCompareSide {
	var cost, latency int64
	for _, item := range results {
		cost += item.Cost
		latency += item.LatencyMs
	}
	status := int16(runDO.Status)
	passRate, avgScore := runDO.PassRate(), runDO.AvgScore()
	return &eval.EvalRunCompareSide{
		RunID:          runDO.ID,
		Version:        runDO.Version,
		Status:         &status,
		CaseTotal:      ptr.Of(runDO.CaseTotal),
		CasePassed:     ptr.Of(runDO.CasePassed),
		PassRate:       &passRate,
		AvgScore:       &avgScore,
		TotalCost:      &cost,
		TotalLatencyMs: &latency,
	}
}

func buildRunConfig(cases []*entity.Case) *entity.RunConfig {
	if len(cases) == 0 {
		return nil
	}
	caseConfigs := slices.Transform(cases, func(caseDO *entity.Case) *entity.CaseConfig {
		return &entity.CaseConfig{
			CaseID:   caseDO.ID,
			Weight:   caseDO.Weight,
			Scorers:  caseDO.Scorers,
			Expected: caseDO.Expected,
		}
	})
	return &entity.RunConfig{
		Repeat: 1,
		Cases:  caseConfigs,
	}
}
func draftModelID(draftDO *agentEntity.AgentDraft) int64 {
	if draftDO == nil || draftDO.ModelInfo.ModelID == "" {
		return 0
	}
	id, err := strconv.ParseInt(draftDO.ModelInfo.ModelID, 10, 64)
	if err != nil {
		return 0
	}
	return id
}

func truncateReason(reason string) string {
	const maxLen = 500
	r := []rune(reason)
	if len(r) < maxLen {
		return reason
	}
	return string(r[:maxLen])
}

func versionLabel(info *agentEntity.AgentVersionInfo) string {
	if info == nil {
		return ""
	}
	if info.Version != "" {
		return info.Version
	}
	return strconv.FormatInt(info.VersionID, 10)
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
		ID:         datasetDO.ID,
		SpaceID:    datasetDO.SpaceID,
		AgentID:    datasetDO.AgentID,
		TargetType: new(int16(datasetDO.TargetType)),
		Name:       datasetDO.Name,
		CreatedAt:  datasetDO.CreatedAt,
		UpdatedAt:  datasetDO.UpdatedAt,
	}
	if datasetDO.WorkflowID > 0 {
		datasetTO.WorkflowID = &datasetDO.WorkflowID
	}
	if datasetDO.Description != "" {
		datasetTO.Description = &datasetDO.Description
	}
	if datasetDO.CaseCount > 0 {
		datasetTO.CaseCount = &datasetDO.CaseCount
	}
	if datasetDO.Mode > 0 {
		datasetTO.Mode = new(int16(datasetDO.Mode))
	}
	if datasetDO.KnowledgeIDs != nil {
		datasetTO.KnowledgeIds = slices.Transform(datasetDO.KnowledgeIDs, conv.Int64ToStr)
	}
	if datasetDO.Retrieval != nil {
		datasetTO.Retrieval = retrieveConfigDo2To(datasetDO.Retrieval)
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
	if caseDO.Labels != nil {
		caseTO.Labels = labelsToTo(caseDO.Labels)
	}
	return caseTO
}

func resultDo2To(resultDO *entity.Result) *eval.EvalResult {
	resultTO := &eval.EvalResult{
		ID:        resultDO.ID,
		RunID:     resultDO.RunID,
		CaseID:    resultDO.CaseID,
		Status:    resultDO.Status,
		Score:     resultDO.Score,
		CreatedAt: resultDO.CreatedAt,
	}
	if resultDO.WorkflowExecutionID > 0 {
		resultTO.WorkflowExecutionID = &resultDO.WorkflowExecutionID
	}
	if resultDO.CaseInput != "" {
		resultTO.CaseInput = &resultDO.CaseInput
	}
	if resultDO.Reason != "" {
		resultTO.Reason = &resultDO.Reason
	}
	if resultDO.Output != "" {
		resultTO.Output = &resultDO.Output
	}
	if resultDO.ChatRunID > 0 {
		resultTO.ChatRunID = &resultDO.ChatRunID
	}
	if resultDO.LatencyMs > 0 {
		resultTO.LatencyMs = &resultDO.LatencyMs
	}
	if resultDO.Cost > 0 {
		resultTO.Cost = &resultDO.Cost
	}
	if resultDO.HitRank != nil {
		hitRank := int16(*resultDO.HitRank)
		resultTO.HitRank = &hitRank
	}
	if resultDO.NDCG != nil {
		ndcg := float64(*resultDO.NDCG) / 10000
		resultTO.Ndcg = &ndcg
	}
	if resultDO.RecallTotal > 0 {
		resultTO.RecallHits = new(resultDO.RecallHits)
		resultTO.RecallTotal = new(resultDO.RecallTotal)
	}
	if len(resultDO.Retrieved) > 0 {
		resultTO.Retrieved = hitsToTo(resultDO.Retrieved)
	}
	return resultTO
}

func versionInfo2To(versionInfo *agentEntity.AgentVersionInfo) *eval.EvalVersionInfo {
	versionTO := &eval.EvalVersionInfo{
		VersionID: versionInfo.VersionID,
		AgentID:   versionInfo.AgentID,
		Version:   versionInfo.Version,
		CreatedAt: versionInfo.CreatedAt,
	}
	if versionInfo.Name != "" {
		versionTO.Name = &versionInfo.Name
	}
	if versionInfo.VersionDesc != "" {
		versionTO.VersionDesc = &versionInfo.VersionDesc
	}
	if versionInfo.Online {
		versionTO.Online = &versionInfo.Online
	}
	return versionTO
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

func runDo2To(runDO *entity.Run) *eval.EvalRun {
	runTO := &eval.EvalRun{
		ID:        runDO.ID,
		DatasetID: runDO.DatasetID,
		AgentID:   runDO.AgentID,
		VersionID: runDO.VersionID,
		Version:   runDO.Version,
		Status:    int16(runDO.Status),
		CreatedAt: runDO.CreatedAt,
	}
	if runDO.JudgeModelID > 0 {
		runTO.JudgeModelID = &runDO.JudgeModelID
	}
	if runDO.CasePassed > 0 {
		runTO.CasePassed = &runDO.CasePassed
	}
	if runDO.ScoreSum > 0 {
		runTO.ScoreSum = &runDO.ScoreSum
	}
	if runDO.CaseTotal > 0 {
		runTO.CaseTotal = &runDO.CaseTotal
		passRate := runDO.PassRate()
		avgScore := runDO.AvgScore()
		runTO.PassRate = &passRate
		runTO.AvgScore = &avgScore
	}
	if runDO.Mode > 0 {
		runTO.Mode = ptr.Of(int16(runDO.Mode))
	}
	if runDO.MetricK > 0 {
		runTO.MetricK = ptr.Of(runDO.MetricK)
	}
	if runDO.Mode == entity.DatasetModeRetrieval && runDO.CaseTotal > 0 {
		hitRate, mrr := runDO.HitRate(), runDO.MRR()
		recall, ndcg := runDO.RecallRate(), runDO.NDCGAvg()
		runTO.HitAtK, runTO.MrrAtK = &hitRate, &mrr
		runTO.RecallAtK, runTO.NdcgAtK = &recall, &ndcg
	}
	if runDO.StartedAt > 0 {
		runTO.StartedAt = &runDO.StartedAt
	}
	if runDO.CompletedAt > 0 {
		runTO.CompletedAt = &runDO.CompletedAt
	}
	if runDO.FailedReason != "" {
		runTO.FailedReason = &runDO.FailedReason
	}
	return runTO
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

func retrieveConfigTo2Do(configTO *eval.EvalRetrievalConfig) *entity.RetrievalConfig {
	if configTO == nil {
		return nil
	}
	configDO := &entity.RetrievalConfig{}
	if configTO.TopK != nil {
		configDO.TopK = *configTO.TopK
	}
	if configTO.K != nil {
		configDO.K = *configTO.K
	}
	if configTO.Routes != nil {
		configDO.Routes = configTO.Routes
	}
	if configTO.MinRerank != nil {
		configDO.MinRerank = *configTO.MinRerank
	}
	if configTO.DocLevel != nil {
		configDO.DocLevel = *configTO.DocLevel
	}
	return configDO
}

func labelsToTo(list []*entity.ChunkLabel) []*eval.EvalChunkLabel {
	out := make([]*eval.EvalChunkLabel, 0, len(list))
	for _, label := range list {
		if label == nil {
			continue
		}
		item := &eval.EvalChunkLabel{SliceID: label.SliceID, Grade: ptr.Of(label.Grade)}
		if label.DocumentID > 0 {
			item.DocumentID = ptr.Of(label.DocumentID)
		}
		out = append(out, item)
	}
	return out
}

func labelsToDO(list []*eval.EvalChunkLabel) []*entity.ChunkLabel {
	out := make([]*entity.ChunkLabel, 0, len(list))
	for _, item := range list {
		if item == nil || item.GetSliceID() <= 0 {
			continue
		}
		out = append(out, &entity.ChunkLabel{
			SliceID:    item.GetSliceID(),
			DocumentID: item.GetDocumentID(),
			Grade:      item.GetGrade(),
		})
	}
	return out
}

func retrieveConfigDo2To(configDO *entity.RetrievalConfig) *eval.EvalRetrievalConfig {
	return &eval.EvalRetrievalConfig{
		TopK:      &configDO.TopK,
		K:         &configDO.K,
		Routes:    configDO.Routes,
		MinRerank: &configDO.MinRerank,
		DocLevel:  &configDO.DocLevel,
	}
}

func hitsToTo(list []*entity.RetrievalHit) []*eval.EvalRetrievalHit {
	out := make([]*eval.EvalRetrievalHit, 0, len(list))
	for _, hit := range list {
		if hit == nil {
			continue
		}
		item := &eval.EvalRetrievalHit{SliceID: hit.SliceID, Score: ptr.Of(hit.Score)}
		if hit.DocumentID > 0 {
			item.DocumentID = ptr.Of(hit.DocumentID)
		}
		if hit.Grade >= 0 {
			item.Grade = ptr.Of(hit.Grade)
		}
		out = append(out, item)
	}
	return out
}
