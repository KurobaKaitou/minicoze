package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/api/model/agent"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/entity"
	singleagent "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	user "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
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
	DomainSVC   singleagent.SingleAgentService
	WorkflowSVC workflowService.WorkflowService
	UserSVC     user.UserService
}

func (s *ApplicationService) CreateDraft(ctx context.Context, req *agent.CreateAgentDraftRequest) (resp *agent.CreateAgentDraftResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	err = s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid)
	if err != nil {
		return nil, err
	}
	draftDO, err := s.DomainSVC.CreateDraft(ctx, singleagent.CreateDraftParams{
		SpaceID:     req.GetSpaceID(),
		Name:        req.GetName(),
		Description: req.GetDescription(),
		IconURI:     req.GetIconURI(),
		ModelInfo:   modelInfoTo2Do(req.GetModelInfo()),
		Prompt:      req.GetPrompt(),
		CreatorID:   uid,
	})
	if err != nil {
		return nil, err
	}
	return &agent.CreateAgentDraftResponse{
		Data: draftDo2To(draftDO),
		Code: 0,
	}, nil
}

func (s *ApplicationService) GetDraft(ctx context.Context, req *agent.GetAgentDraftRequest) (resp *agent.GetAgentDraftResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	draftDO, err := s.DomainSVC.GetDraft(ctx, req.GetAgentID(), uid)
	if err != nil {
		return nil, err
	}
	return &agent.GetAgentDraftResponse{
		Data: draftDo2To(draftDO),
		Code: 0,
	}, nil
}

func (s *ApplicationService) ListDrafts(ctx context.Context, req *agent.ListAgentDraftsRequest) (resp *agent.ListAgentDraftsResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err = s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	draftDOs, err := s.DomainSVC.ListDrafts(ctx, req.GetSpaceID())
	if err != nil {
		return nil, err
	}
	return &agent.ListAgentDraftsResponse{
		Data: slices.Transform(draftDOs, draftDo2To),
		Code: 0,
	}, nil
}

func (s *ApplicationService) UpdateDraft(ctx context.Context, req *agent.UpdateAgentDraftRequest) (resp *agent.UpdateAgentDraftResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	draftDO, err := s.DomainSVC.UpdateDraft(ctx, singleagent.UpdateDraftParams{
		AgentID:         req.GetAgentID(),
		Name:            req.Name,
		Description:     req.Description,
		IconURI:         req.IconURI,
		ModelInfo:       modelInfoTo2DoPtr(req.GetModelInfo()),
		Prompt:          req.Prompt,
		OnboardingInfo:  onboardingInfoTo2DoPtr(req.GetOnboardingInfo()),
		Plugin:          req.Plugin,
		Knowledge:       req.Knowledge,
		Workflow:        req.Workflow,
		DatabaseConfig:  req.DatabaseConfig,
		ShortcutCommand: req.ShortcutCommand,
	}, uid)
	if err != nil {
		return nil, err
	}
	if err := s.syncWorkflowRefs(ctx, req.GetAgentID(), req.Workflow); err != nil {
		return nil, err
	}
	return &agent.UpdateAgentDraftResponse{
		Data: draftDo2To(draftDO),
		Code: 0,
	}, nil
}

func (s *ApplicationService) DeleteDraft(ctx context.Context, req *agent.DeleteAgentDraftRequest) (resp *agent.DeleteAgentDraftResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	err = s.DomainSVC.DeleteDraft(ctx, req.GetAgentID(), uid)
	if err != nil {
		return nil, err
	}
	if s.WorkflowSVC != nil {
		if clearErr := s.WorkflowSVC.ClearAgentWorkflowRefs(context.WithoutCancel(ctx), req.GetAgentID()); clearErr != nil {
			logs.CtxErrorf(ctx, "[agent] clear workflow refs %d failed: %v", req.GetAgentID(), clearErr)
		}
	}
	return &agent.DeleteAgentDraftResponse{
		Code: 0,
	}, nil
}

func (s *ApplicationService) Publish(ctx context.Context, req *agent.PublishAgentRequest) (resp *agent.PublishAgentResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	publishTime := time.Now().UnixMilli()
	// 渠道不传时按 IDL 约定兜底成 ["api"]
	connectors := req.GetConnectors()
	if len(connectors) == 0 {
		connectors = []string{string(entity.ConnectorAPI)}
	}
	if err := s.checkWorkflowRefs(ctx, req.GetAgentID(), uid); err != nil {
		return nil, err
	}
	version, err := s.DomainSVC.PublishDraft(ctx, singleagent.PublishVersionParams{
		AgentID:     req.GetAgentID(),
		Connectors:  connectors,
		VersionDesc: req.GetVersionDesc(),
	}, uid)
	if err != nil {
		return nil, err
	}
	return &agent.PublishAgentResponse{
		Data: &agent.AgentVersionInfo{
			AgentID:   req.GetAgentID(),
			Version:   version,
			CreatedAt: publishTime,
		},
		Code: 0,
	}, nil
}

func (s *ApplicationService) ListPublishHistory(ctx context.Context, req *agent.ListAgentPublishHistoryRequest) (resp *agent.ListAgentPublishHistoryResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	publishDOs, err := s.DomainSVC.ListPublishHistory(ctx, req.GetAgentID(), uid)
	if err != nil {
		return nil, err
	}
	publishInfos := slices.Transform(publishDOs, publishDo2To)
	return &agent.ListAgentPublishHistoryResponse{
		Data: publishInfos,
		Code: 0,
	}, nil
}

// syncWorkflowRefs 把 agent.workflow（jsonb 文本）映射成 workflow_reference 行。
func (s *ApplicationService) syncWorkflowRefs(ctx context.Context, agentID int64, agentWorkflowJSON *string) error {
	if s.WorkflowSVC == nil || agentWorkflowJSON == nil {
		return nil
	}
	if err := s.WorkflowSVC.SyncAgentWorkflowRefs(ctx, agentID, parseWorkflowIDs(*agentWorkflowJSON)); err != nil {
		logs.CtxErrorf(ctx, "[agent] sync workflow refs %d failed: %v", agentID, err)
		return err
	}
	return nil
}

func (s *ApplicationService) checkWorkflowRefs(ctx context.Context, agentID, userID int64) error {
	if s.WorkflowSVC == nil {
		return nil
	}
	draftDO, err := s.DomainSVC.GetDraft(ctx, agentID, userID)
	if err != nil {
		return err
	}
	for _, workflowID := range parseWorkflowIDs(draftDO.Workflow) {
		metaDO, versionDO, err := s.WorkflowSVC.GetPublishedVersion(ctx, workflowID)
		if err != nil {
			return err
		}
		name := fmt.Sprintf("#%d", workflowID)
		if metaDO != nil && metaDO.Name != "" {
			name = metaDO.Name
		}
		if versionDO == nil {
			return errorx.New(errno.ErrAgentInvalidParamCode, errorx.KVf("msg", "workflow %s has no published version, publish it before publishing the agent", name))
		}
	}
	return nil
}

func parseWorkflowIDs(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" || raw == "null" || raw == "{}" || raw == "[]" {
		return nil
	}
	var wrapper struct {
		WorkflowIDs []any `json:"workflow_ids"`
	}
	if err := json.Unmarshal([]byte(raw), &wrapper); err == nil && len(wrapper.WorkflowIDs) > 0 {
		return workflowIDsOf(wrapper.WorkflowIDs)
	}
	var list []any
	if err := json.Unmarshal([]byte(raw), &list); err == nil {
		return workflowIDsOf(list)
	}
	return nil
}

func workflowIDsOf(items []any) []int64 {
	out := make([]int64, 0, len(items))
	seen := make(map[int64]bool, len(items))
	for _, item := range items {
		id, ok := conv.ToInt64(item)
		if !ok || id <= 0 || seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	return out
}

func draftDo2To(draftDO *entity.AgentDraft) *agent.AgentDraftInfo {
	return &agent.AgentDraftInfo{
		AgentID:         draftDO.AgentID,
		SpaceID:         draftDO.SpaceID,
		Name:            draftDO.Name,
		Description:     draftDO.Description,
		IconURI:         draftDO.IconURI,
		ModelInfo:       modelInfoDo2To(draftDO.ModelInfo),
		Prompt:          draftDO.Prompt,
		OnboardingInfo:  onboardingInfoDo2To(draftDO.OnboardingInfo),
		Plugin:          draftDO.Plugin,
		Knowledge:       draftDO.Knowledge,
		Workflow:        draftDO.Workflow,
		DatabaseConfig:  draftDO.DatabaseConfig,
		ShortcutCommand: draftDO.ShortcutCommand,
		BotMode:         int16(draftDO.BotMode),
		CreatedAt:       draftDO.CreatedAt,
		UpdatedAt:       draftDO.UpdatedAt,
	}
}

func modelInfoTo2DoPtr(in *agent.ModelInfo) *entity.ModelInfo {
	if in == nil {
		return nil
	}
	do := modelInfoTo2Do(in)
	return &do
}

func onboardingInfoTo2DoPtr(in *agent.OnboardingInfo) *entity.OnboardingInfo {
	if in == nil {
		return nil
	}
	do := onboardingInfoTo2Do(in)
	return &do
}

func modelInfoTo2Do(modelInfoTO *agent.ModelInfo) entity.ModelInfo {
	if modelInfoTO == nil {
		return entity.ModelInfo{}
	}
	return entity.ModelInfo{
		ModelID:       ptr.From(modelInfoTO.ModelID),
		Temperature:   ptr.From(modelInfoTO.Temperature),
		TopP:          ptr.From(modelInfoTO.TopP),
		MaxTokens:     ptr.From(modelInfoTO.MaxTokens),
		ContextRounds: ptr.From(modelInfoTO.ContextRounds),
	}
}
func modelInfoDo2To(modelInfoDO entity.ModelInfo) *agent.ModelInfo {
	modelInfoTo := &agent.ModelInfo{}
	if modelInfoDO.ModelID != "" {
		modelInfoTo.ModelID = &modelInfoDO.ModelID
	}
	if modelInfoDO.Temperature != 0 {
		modelInfoTo.Temperature = &modelInfoDO.Temperature
	}
	if modelInfoDO.TopP != 0 {
		modelInfoTo.TopP = &modelInfoDO.TopP
	}
	if modelInfoDO.MaxTokens != 0 {
		modelInfoTo.MaxTokens = &modelInfoDO.MaxTokens
	}
	if modelInfoDO.ContextRounds != 0 {
		modelInfoTo.ContextRounds = &modelInfoDO.ContextRounds
	}
	return modelInfoTo
}

func onboardingInfoDo2To(onboardingInfoDO entity.OnboardingInfo) *agent.OnboardingInfo {
	onboardingInfoTO := &agent.OnboardingInfo{
		SuggestedQuestions: onboardingInfoDO.SuggestedQuestions,
	}
	if onboardingInfoDO.OpeningStatement != "" {
		onboardingInfoTO.OpeningStatement = &onboardingInfoDO.OpeningStatement
	}
	return onboardingInfoTO
}

func onboardingInfoTo2Do(onboardingInfoTO *agent.OnboardingInfo) entity.OnboardingInfo {
	if onboardingInfoTO == nil {
		return entity.OnboardingInfo{}
	}
	return entity.OnboardingInfo{
		OpeningStatement:   ptr.From(onboardingInfoTO.OpeningStatement),
		SuggestedQuestions: onboardingInfoTO.SuggestedQuestions,
	}
}

func publishDo2To(publishDO *entity.AgentPublish) *agent.AgentPublishInfo {
	info := &agent.AgentPublishInfo{
		Version:     publishDO.Version,
		Connectors:  publishDO.Connectors,
		VersionDesc: &publishDO.VersionDesc,
		PublishedAt: publishDO.PublishedAt,
	}
	if publishDO.VersionDesc != "" {
		info.VersionDesc = &publishDO.VersionDesc
	}
	return info
}
