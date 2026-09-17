package conversation

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/api/model/conversation"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	singleagent "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	conv "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	modelEntity "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/ternary"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/cloudwego/hertz/pkg/common/json"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC      conv.ConversationService
	ModelSVC       modelmgr.ModelService
	SingleAgentSVC singleagent.SingleAgentService
}

type trajectoryModel struct {
	name            string
	contextWindow   int64
	maxOutputTokens int64
	provider        string
}

type runSnapshot struct {
	Model         string `json:"model"`
	Provider      string `json:"provider"`
	HistoryCount  *int32 `json:"history_count"`
	HistoryRounds *int32 `json:"history_rounds"`
}

func (s *ApplicationService) ListConversations(ctx context.Context, req *conversation.ListConversationsRequest) (resp *conversation.ListConversationsResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	conversationDOs, err := s.DomainSVC.ListConversations(ctx, req.GetModelID(), uid)
	if err != nil {
		return nil, err
	}
	return &conversation.ListConversationsResponse{
		Data: slices.Transform(conversationDOs, conversationDo2To),
		Code: 0,
	}, nil
}

func (s *ApplicationService) CreateConversation(ctx context.Context, req *conversation.CreateConversationRequest) (resp *conversation.CreateConversationResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	conversationDO, err := s.DomainSVC.CreateConversation(ctx, conv.CreateConversationParams{
		ModelID:   req.GetModelID(),
		Name:      req.GetName(),
		CreatorID: uid,
	})
	if err != nil {
		return nil, err
	}
	return &conversation.CreateConversationResponse{
		Data: conversationDo2To(conversationDO),
		Code: 0,
	}, nil
}

func (s *ApplicationService) DeleteConversation(ctx context.Context, req *conversation.DeleteConversationRequest) (resp *conversation.DeleteConversationResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	err = s.DomainSVC.DeleteConversation(ctx, req.GetConversationID(), uid)
	if err != nil {
		return nil, err
	}
	return &conversation.DeleteConversationResponse{
		Code: 0,
	}, nil
}

func (s *ApplicationService) ListMessages(ctx context.Context, req *conversation.ListMessagesRequest) (resp *conversation.ListMessagesResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	limit := ternary.IFElse(req.GetLimit() <= 0, 100, req.GetLimit())
	messageDOs, err := s.DomainSVC.ListMessages(ctx, req.GetConversationID(), uid, int(limit))
	if err != nil {
		return nil, err
	}
	return &conversation.ListMessagesResponse{
		Data: slices.Transform(messageDOs, messageDo2To),
		Code: 0,
	}, nil

}

func (s *ApplicationService) AppendMessage(ctx context.Context, req *conversation.AppendMessageRequest) (resp *conversation.AppendMessageResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	messageDO, err := s.DomainSVC.CreateMessage(ctx, conv.CreateMessageParams{
		ConversationID: req.GetConversationID(),
		Role:           entity.MessageRole(req.GetRole()),
		Content:        req.GetContent(),
		UserID:         uid,
	})
	if err != nil {
		return nil, err
	}
	return &conversation.AppendMessageResponse{
		Data: messageDo2To(messageDO),
		Code: 0,
	}, nil
}

func (s *ApplicationService) ClearHistory(ctx context.Context, req *conversation.ClearHistoryRequest) (resp *conversation.ClearHistoryResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	err = s.DomainSVC.ClearHistory(ctx, req.GetConversationID(), uid)
	if err != nil {
		return nil, err
	}
	return &conversation.ClearHistoryResponse{
		Code: 0,
	}, nil
}

func (s *ApplicationService) UpdateConversationModel(ctx context.Context, req *conversation.UpdateConversationModelRequest) (
	resp *conversation.UpdateConversationModelResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	modelDO, err := s.ModelSVC.GetModel(ctx, req.GetModelID())
	if err != nil {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "model not found"))
	}
	if modelDO.Status != modelEntity.ModelStatusEnabled {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "model is disabled"))
	}
	conversationDO, err := s.DomainSVC.UpdateConversationModel(ctx, req.GetConversationID(), req.GetModelID(), uid)
	if err != nil {
		return nil, err
	}
	return &conversation.UpdateConversationModelResponse{
		Code: 0,
		Data: conversationDo2To(conversationDO),
	}, nil
}

func (s *ApplicationService) ListTrajectory(ctx context.Context, req *conversation.ListTrajectoryRequest) (resp *conversation.ListTrajectoryResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	sectionOnly := true
	if req.GetCurrentSectionOnly() {
		sectionOnly = req.GetCurrentSectionOnly()
	}
	runDOs, err := s.DomainSVC.ListRuns(ctx, req.GetConversationID(), uid, sectionOnly, int(req.GetLimit()))
	if err != nil {
		return nil, err
	}
	resp = &conversation.ListTrajectoryResponse{
		Code: 0,
		Data: make([]*conversation.TrajectoryRun, 0, len(runDOs)),
	}
	if len(runDOs) == 0 {
		return resp, nil
	}
	snapshots := make(map[int64]*runSnapshot, len(runDOs))
	for _, runDO := range runDOs {
		snapshots[runDO.ID] = parseRunSnapshot(runDO.ChatRequest)
	}

	runIDs := slices.Transform(runDOs, func(runDO *entity.Run) int64 {
		return runDO.ID
	})

	messageDOs, err := s.DomainSVC.ListMessagesByRunIDs(ctx, req.GetConversationID(), uid, runIDs)
	if err != nil {
		return nil, err
	}
	messageByRun := slices.GroupBy(messageDOs, func(m *entity.Message) (int64, *entity.Message) {
		return m.RunID, m
	})

	metaCache := make(map[int64]trajectoryModel)
	resolveMeta := func(modelID int64, snap *runSnapshot) trajectoryModel {
		if meta, ok := metaCache[modelID]; ok {
			return meta
		}
		if modelDO, err := s.ModelSVC.GetModel(ctx, modelID); err == nil {
			meta := trajectoryModel{
				name:            modelDO.Name,
				contextWindow:   modelDO.ContextWindow,
				maxOutputTokens: modelDO.MaxOutputTokens,
			}
			if providerDO, err := s.ModelSVC.GetProvider(ctx, modelDO.ProviderID); err == nil {
				meta.provider = providerDO.Name
			}
			metaCache[modelID] = meta
			return meta
		}
		if snap != nil {
			return trajectoryModel{name: snap.Model, provider: snap.Provider}
		}
		return trajectoryModel{}
	}

	for _, runDO := range runDOs {
		snap := snapshots[runDO.ID]
		resp.Data = append(resp.Data, runDo2Trajectory(runDO, resolveMeta(runDO.ModelID, snap), snap, messageByRun[runDO.ID]))
	}
	return resp, nil
}

func (s *ApplicationService) GetDebugSession(ctx context.Context, req *conversation.DebugSessionRequest) (resp *conversation.DebugSessionResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	draftDO, err := s.SingleAgentSVC.GetDraft(ctx, req.GetAgentID(), uid)
	if err != nil {
		return nil, err
	}
	conversationDO, exist, err := s.DomainSVC.GetConversationByAgent(ctx, draftDO.AgentID, uid)
	if err != nil {
		return nil, err
	}
	if !exist {
		// 从未调试过:返回空视图(不创建,创建留给首轮 StreamChat)
		return &conversation.DebugSessionResponse{
			Code: 0,
			Data: &conversation.DebugSessionData{
				ConversationID: 0,
				Messages:       []*conversation.DebugMessage{},
			},
		}, nil
	}
	messageDOs, err := s.DomainSVC.ListMessages(ctx, conversationDO.ID, uid, 100)
	if err != nil {
		return nil, err
	}
	messages := slices.Transform(messageDOs, func(messageDO *entity.Message) *conversation.DebugMessage {
		message := &conversation.DebugMessage{
			MessageID: messageDO.ID,
			Role:      string(messageDO.Role),
			Content:   messageDO.Content,
			CreatedAt: messageDO.CreatedAt,
		}
		if messageDO.ReasoningContent != "" {
			message.ReasoningContent = &messageDO.ReasoningContent
		}
		return message
	})
	return &conversation.DebugSessionResponse{
		Data: &conversation.DebugSessionData{
			ConversationID: conversationDO.ID,
			Messages:       messages,
		},
		Code: 0,
	}, err
}

func parseRunSnapshot(raw string) *runSnapshot {
	if raw == "" {
		return nil
	}
	var snap runSnapshot
	if err := json.Unmarshal([]byte(raw), &snap); err != nil {
		return nil
	}
	return &snap
}

func runDo2Trajectory(runDO *entity.Run, model trajectoryModel, snapshot *runSnapshot, messageDOs []*entity.Message) *conversation.TrajectoryRun {
	run := &conversation.TrajectoryRun{
		RunID:        runDO.ID,
		Status:       string(runDO.Status),
		ModelID:      runDO.ModelID,
		ModelName:    model.name,
		CreatedAt:    runDO.CreatedAt,
		FirstTokenAt: runDO.FirstTokenAt,
		CompletedAt:  runDO.CompletedAt,
		FailedAt:     runDO.FailedAt,
		Messages:     make([]*conversation.TrajectoryMessage, 0, len(messageDOs)),
	}
	if model.name != "" {
		contextWindow, maxOutputTokens := model.contextWindow, model.maxOutputTokens
		run.ContextWindow = &contextWindow
		run.MaxOutputTokens = &maxOutputTokens
	}
	if model.provider != "" {
		providerName := model.provider
		run.ProviderName = &providerName
	}
	if runDO.LastError != "" {
		lastError := runDO.LastError
		run.LastError = &lastError
	}
	if runDO.Usage != nil {
		inputTokens, outputTokens := runDO.Usage.InputTokens, runDO.Usage.OutputTokens
		run.InputTokens = &inputTokens
		run.OutputTokens = &outputTokens
	}
	if snapshot != nil {
		if snapshot.Model != "" {
			modelNameSnapshot := snapshot.Model
			run.ModelNameSnapshot = &modelNameSnapshot
		}
	}
	if snapshot != nil && snapshot.HistoryCount != nil {
		run.HistoryCount = snapshot.HistoryCount
	}
	if snapshot != nil && snapshot.HistoryRounds != nil {
		run.HistoryRounds = snapshot.HistoryRounds
	}
	for _, messageDO := range messageDOs {
		msg := &conversation.TrajectoryMessage{
			MessageID: messageDO.ID,
			Role:      string(messageDO.Role),
			Content:   messageDO.Content,
			CreatedAt: messageDO.CreatedAt,
		}
		if messageDO.ReasoningContent != "" {
			reasoning := messageDO.ReasoningContent
			msg.ReasoningContent = &reasoning
		}
		run.Messages = append(run.Messages, msg)
	}
	return run
}

func conversationDo2To(conversationDO *entity.Conversation) *conversation.ConversationInfo {
	return &conversation.ConversationInfo{
		ConversationID: conversationDO.ID,
		ModelID:        conversationDO.ModelID,
		Name:           conversationDO.Name,
		CreatedAt:      conversationDO.CreatedAt,
		UpdatedAt:      conversationDO.UpdatedAt,
	}
}

func messageDo2To(messageDO *entity.Message) *conversation.MessageInfo {
	return &conversation.MessageInfo{
		MessageID:        messageDO.ID,
		ConversationID:   messageDO.ConversationID,
		RunID:            messageDO.RunID,
		Role:             string(messageDO.Role),
		ContentType:      messageDO.ContentType,
		Content:          messageDO.Content,
		ReasoningContent: &messageDO.ReasoningContent,
		Status:           int16(messageDO.Status),
		CreatedAt:        messageDO.CreatedAt,
	}
}
