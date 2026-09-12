package chat

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/api/model/chat"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	conversation "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	modelEntity "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/llm"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/cloudwego/eino/schema"
	"github.com/cloudwego/hertz/pkg/common/json"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	ConversationSVC conversation.ConversationService
	ModelSVC        modelmgr.ModelService
}
type SendFunc func(event string, data any)

func (s *ApplicationService) StreamChat(ctx context.Context, req *chat.StreamChatRequest, send SendFunc) (resp *chat.StreamChatResponse, err error) {
	if checkErr := checkParams(ctx, req); checkErr != nil {
		return nil, checkErr
	}
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	content := req.GetContent()
	conv, err := s.ConversationSVC.GetConversation(ctx, req.GetConversationID(), uid)
	if err != nil {
		return nil, err
	}
	model, provider, err := s.resolveModelWithProvider(ctx, conv.ModelID)
	if err != nil {
		return nil, err
	}
	// enter stream
	send(EventChatCreated, map[string]any{
		"conversation_id": conv.ID,
	})
	snapshot, err := json.Marshal(map[string]any{
		"model":           model.Name,
		"provider":        provider.Name,
		"conversation_id": conv.ID,
		"content":         content,
	})
	if err != nil {
		snapshot = []byte("{}")
	}
	run, err := s.ConversationSVC.CreateRunRecord(ctx, &conversationEntity.Run{
		ConversationID: conv.ID,
		ModelID:        model.ID,
		UserID:         uid,
		CreatorID:      uid,
		ChatRequest:    string(snapshot),
	})
	if err != nil {
		return nil, err
	}
	msgID := fmt.Sprintf("pending_%d_%d", time.Now().UnixMilli(), run.ID)
	err = s.ConversationSVC.StepRunRecordInProgress(ctx, run.ID)
	if err != nil {
		return nil, err
	}
	var runErr error
	defer func() {
		if runErr != nil {
			_ = s.ConversationSVC.StepRunRecordFailed(ctx, run.ID, runErr.Error())
			send(EventChatFailed, map[string]any{"msg": runErr.Error()})
		}
		send(EventStreamDone, map[string]any{})
	}()

	userMsg, err := s.ConversationSVC.CreateMessage(ctx, conversation.CreateMessageParams{
		ConversationID: conv.ID,
		RunID:          run.ID,
		Role:           conversationEntity.MessageRoleUser,
		Content:        content,
		UserID:         uid,
	})
	if err != nil {
		runErr = fmt.Errorf("save user message: %w", err)
		return nil, err
	}
	const historyRounds = 10
	history, err := s.ConversationSVC.AssembleHistory(ctx, conv, historyRounds)
	if err != nil {
		runErr = fmt.Errorf("assemble history: %w", err)
		return nil, err
	}
	modelMessages := toSchemaMessage(history, userMsg.Content)
	chatModel, err := llm.BuildChatModel(ctx, llm.BuildParams{
		Protocol: provider.Protocol,
		BaseURL:  provider.BaseURL,
		APIKey:   provider.APIKey,
		Model:    model.Name,
	})
	if err != nil {
		runErr = fmt.Errorf("build chat model: %w", err)
		return nil, err
	}
	respReader, err := chatModel.Stream(ctx, modelMessages)
	if err != nil {
		runErr = fmt.Errorf("stream chat model: %w", err)
		return nil, err
	}
	var full, reasoning strings.Builder
	var usage *conversationEntity.Usage
	for {
		chunk, err := respReader.Recv()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			runErr = fmt.Errorf("read chunk: %w", err)
			return nil, err
		}
		if chunk.ReasoningContent != "" {
			reasoning.WriteString(chunk.ReasoningContent)
			send(EventReasoningDelta, map[string]any{"id": msgID, "content": chunk.ReasoningContent})
		}
		if chunk.Content != "" {
			full.WriteString(chunk.Content)
			send(EventMessageDelta, map[string]any{"id": msgID, "content": chunk.Content})
		}
		if chunk.ResponseMeta != nil && chunk.ResponseMeta.Usage != nil {
			u := chunk.ResponseMeta.Usage
			usage = &conversationEntity.Usage{
				InputTokens:  int64(u.PromptTokens),
				OutputTokens: int64(u.CompletionTokens),
			}
		}
	}
	assistantMsg, err := s.ConversationSVC.CreateMessage(ctx, conversation.CreateMessageParams{
		ConversationID: conv.ID,
		RunID:          run.ID,
		UserID:         uid,
		Role:           conversationEntity.MessageRoleAssistant,
		Content:        full.String(),
		Reasoning:      reasoning.String(),
	})
	if err != nil {
		runErr = fmt.Errorf("create assistant: %w", err)
		return nil, err
	}
	if reasoning.Len() > 0 {
		send(EventReasoningCompleted, map[string]any{"id": msgID, "reasoning": reasoning.String()})
	}
	send(EventMessageCompleted, map[string]any{
		"id":      fmt.Sprintf("%d", assistantMsg.ID),
		"role":    "assistant",
		"content": full.String(),
	})
	err = s.ConversationSVC.StepRunRecordCompleted(ctx, run.ID, usage)
	if err != nil {
		runErr = fmt.Errorf("step run record: %w", err)
	}
	send(EventChatCompleted, map[string]any{
		"conversation_id": fmt.Sprintf("%d", conv.ID),
		"run_id":          fmt.Sprintf("%d", run.ID),
	})
	return &chat.StreamChatResponse{
		Code: 0,
	}, nil

}
func toSchemaMessage(history []*conversationEntity.Message, content string) []*schema.Message {
	messages := make([]*schema.Message, 0, len(history)+2)
	messages = append(messages, &schema.Message{
		Role:    schema.System,
		Content: "You are a helpful assistant!",
	})
	for _, msg := range history {
		messages = append(messages, &schema.Message{
			Role:    schema.RoleType(msg.Role),
			Content: msg.Content,
		})
	}
	messages = append(messages, &schema.Message{
		Role:    schema.User,
		Content: content,
	})
	return messages
}
func (s *ApplicationService) resolveModelWithProvider(ctx context.Context, modelID int64) (*modelEntity.Model, *modelEntity.Provider, error) {
	model, err := s.ModelSVC.GetModel(ctx, modelID)
	if err != nil {
		return nil, nil, err
	}
	provider, err := s.ModelSVC.GetProvider(ctx, model.ProviderID)
	if err != nil {
		return nil, nil, err
	}
	if provider.Status != modelEntity.ProviderStatusEnabled {
		return nil, nil, fmt.Errorf("provider %q is not enabled", provider.Name)
	}
	return model, provider, nil
}

func checkParams(_ context.Context, req *chat.StreamChatRequest) error {
	if req.ConversationID <= 0 {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "conversation id is required"))
	}
	if req.Content == "" {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "content is required"))
	}
	return nil
}
