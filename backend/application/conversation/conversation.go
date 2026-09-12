package conversation

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/api/model/conversation"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/ternary"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC service.ConversationService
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
	conversationDO, err := s.DomainSVC.CreateConversation(ctx, service.CreateConversationParams{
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
	limit := ternary.IFElse(req.GetLimit() <= 0, req.GetLimit(), 100)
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
	messageDO, err := s.DomainSVC.CreateMessage(ctx, service.CreateMessageParams{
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
