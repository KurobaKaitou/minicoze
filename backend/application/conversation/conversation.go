package conversation

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/api/model/conversation"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	conv "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	modelEntity "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/ternary"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC conv.ConversationService
	ModelSVC  modelmgr.ModelService
}

type trajectoryModel struct {
	name     string
	provider string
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
	runDOs, err := s.DomainSVC.ListRuns(ctx, req.GetConversationID(), uid, req.GetCurrentSectionOnly(), int(req.GetLimit()))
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
	resolveMeta := func(modelID int64) trajectoryModel {
		if meta, ok := metaCache[modelID]; ok {
			return meta
		}
		var meta trajectoryModel
		if modelDO, err := s.ModelSVC.GetModel(ctx, modelID); err == nil {
			meta.name = modelDO.Name
			if providerDO, err := s.ModelSVC.GetProvider(ctx, modelDO.ProviderID); err == nil {
				meta.provider = providerDO.Name
			}
		}
		metaCache[modelID] = meta
		return meta
	}
	for _, runDO := range runDOs {
		resp.Data = append(resp.Data, runDo2Trajectory(runDO, resolveMeta(runDO.ModelID), messageByRun[runDO.ID]))
	}
	return resp, nil
}

func runDo2Trajectory(runDO *entity.Run, model trajectoryModel, messageDOs []*entity.Message) *conversation.TrajectoryRun {
	run := &conversation.TrajectoryRun{
		RunID:        runDO.ID,
		Status:       string(runDO.Status),
		ModelID:      runDO.ModelID,
		ModelName:    model.name,
		CreatedAt:    runDO.CreatedAt,
		FirstTokenAt: runDO.FirstTokenAt,
		CompletedAt:  runDO.CompletedAt,
		FailedAt:     runDO.FailedAt,
		// Messages 同样是 required：空数组不能是 null
		Messages: make([]*conversation.TrajectoryMessage, 0, len(messageDOs)),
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
		// 注意：上报 0 与未上报语义不同，这里用取地址保留「已上报 0」
		inputTokens, outputTokens := runDO.Usage.InputTokens, runDO.Usage.OutputTokens
		run.InputTokens = &inputTokens
		run.OutputTokens = &outputTokens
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
