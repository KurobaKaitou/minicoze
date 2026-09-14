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
	conversationService "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	modelEntity "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/llm"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/cloudwego/eino/schema"
	"github.com/cloudwego/hertz/pkg/common/json"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	ConversationSVC conversationService.ConversationService
	ModelSVC        modelmgr.ModelService
}
type SendFunc func(event string, data any) error

const (
	historyRounds = 10
	streamTimeout = 10 * time.Minute
	systemPrompt  = "You are a helpful assistant!"
)

func (s *ApplicationService) StreamChat(ctx context.Context, req *chat.StreamChatRequest, send SendFunc) (resp *chat.StreamChatResponse, err error) {
	if checkErr := checkParams(ctx, req); checkErr != nil {
		return nil, checkErr
	}
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	content := strings.TrimSpace(req.GetContent())
	conversationDO, err := s.ConversationSVC.GetConversation(ctx, req.GetConversationID(), uid)
	if err != nil {
		return nil, err
	}
	modelDO, providerDO, err := s.resolveModelWithProvider(ctx, conversationDO.ModelID)
	if err != nil {
		return nil, err
	}

	// 进入流式阶段
	resp = &chat.StreamChatResponse{Code: 0}

	if sendErr := send(EventChatCreated, map[string]any{
		"conversation_id": fmt.Sprintf("%d", conversationDO.ID),
	}); sendErr != nil {
		return nil, sendErr
	}

	history, err := s.ConversationSVC.AssembleHistory(ctx, conversationDO, historyRounds)
	if err != nil {
		return resp, s.streamFailed(ctx, send, 0, fmt.Errorf("assemble history: %w", err))
	}

	run, err := s.ConversationSVC.CreateRunRecord(ctx, &conversationEntity.Run{
		ConversationID: conversationDO.ID,
		ModelID:        modelDO.ID,
		UserID:         uid,
		CreatorID:      uid,
		ChatRequest:    buildRunSnapshot(modelDO, providerDO, conversationDO, content, history),
	})
	if err != nil {
		return nil, s.streamFailed(ctx, send, 0, fmt.Errorf("create run record: %w", err))
	}
	runID := run.ID

	if err = s.ConversationSVC.StepRunRecordInProgress(ctx, runID); err != nil {
		return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("step run in progress: %w", err))
	}

	userMessage, err := s.ConversationSVC.CreateMessage(ctx, conversationService.CreateMessageParams{
		ConversationID: conversationDO.ID,
		RunID:          runID,
		Role:           conversationEntity.MessageRoleUser,
		Content:        content,
		UserID:         uid,
	})
	if err != nil {
		return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("create user message: %w", err))
	}

	chatModel, err := llm.BuildChatModel(ctx, llm.BuildParams{
		Protocol: providerDO.Protocol,
		BaseURL:  providerDO.BaseURL,
		APIKey:   providerDO.APIKey,
		Model:    modelDO.Name,
	})
	if err != nil {
		return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("build chat model: %w", err))
	}

	streamCtx, cancel := context.WithTimeout(ctx, streamTimeout)
	defer cancel()

	respReader, err := chatModel.Stream(streamCtx, toSchemaMessage(history, userMessage.Content))
	if err != nil {
		return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("stream chat model: %w", err))
	}
	defer respReader.Close()

	var firstTokenAt int64
	var full, reasoning strings.Builder
	var usage *conversationEntity.Usage

recv:
	for {
		chunk, recvErr := respReader.Recv()
		if errors.Is(recvErr, io.EOF) {
			break recv
		}
		if recvErr != nil {
			return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("read chunk: %w", recvErr))
		}
		if firstTokenAt == 0 && (chunk.ReasoningContent != "" || chunk.Content != "") {
			firstTokenAt = time.Now().UnixMilli()
		}
		if chunk.ReasoningContent != "" {
			reasoning.WriteString(chunk.ReasoningContent)
			if sendErr := send(EventReasoningDelta, map[string]any{
				"id":      fmt.Sprintf("%d", runID),
				"content": chunk.ReasoningContent,
			}); sendErr != nil {
				return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("write reasoning delta: %w", err))
			}
		}
		if chunk.Content != "" {
			full.WriteString(chunk.Content)
			if sendErr := send(EventMessageDelta, map[string]any{
				"id":      fmt.Sprintf("%d", runID),
				"content": chunk.Content,
			}); sendErr != nil {
				return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("write content delta: %w", sendErr))
			}
		}
		if chunk.ResponseMeta != nil && chunk.ResponseMeta.Usage != nil {
			u := chunk.ResponseMeta.Usage
			usage = &conversationEntity.Usage{
				InputTokens:  int64(u.PromptTokens),
				OutputTokens: int64(u.CompletionTokens),
			}
		}
	}
	assistantMessage, err := s.ConversationSVC.CreateMessage(ctx, conversationService.CreateMessageParams{
		ConversationID: conversationDO.ID,
		RunID:          runID,
		Role:           conversationEntity.MessageRoleAssistant,
		Content:        full.String(),
		UserID:         uid,
		Reasoning:      reasoning.String(),
	})
	if err != nil {
		return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("create assistant message: %w", err))
	}

	assistantID := fmt.Sprintf("%d", assistantMessage.ID)

	if reasoning.Len() > 0 {
		if sendErr := send(EventReasoningCompleted, map[string]any{
			"id":        assistantID,
			"run_id":    fmt.Sprintf("%d", runID),
			"reasoning": reasoning.String(),
		}); sendErr != nil {
			return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("write reasoning completed: %w", sendErr))
		}
	}

	if sendErr := send(EventMessageCompleted, map[string]any{
		"id":              assistantID,
		"conversation_id": fmt.Sprintf("%d", conversationDO.ID),
		"run_id":          fmt.Sprintf("%d", runID),
		"role":            string(conversationEntity.MessageRoleAssistant),
		"content":         full.String(),
	}); sendErr != nil {
		return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("write content completed: %w", sendErr))
	}

	if err = s.ConversationSVC.StepRunRecordCompleted(ctx, runID, firstTokenAt, usage); err != nil {
		return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("step run record: %w", err))
	}
	if sendErr := send(EventChatCompleted, map[string]any{
		"conversation_id": fmt.Sprintf("%d", conversationDO.ID),
		"run_id":          fmt.Sprintf("%d", runID),
		"message_id":      assistantID,
	}); sendErr != nil {
		logs.CtxWarnf(ctx, "[StreamChat] run %d write chat.completed: %v", runID, sendErr)
	}
	return resp, nil
}

func toSchemaMessage(history []*conversationEntity.Message, content string) []*schema.Message {
	messages := make([]*schema.Message, 0, len(history))
	messages = append(messages, &schema.Message{
		Role:    schema.System,
		Content: systemPrompt,
	})
	for _, message := range history {
		messages = append(messages, &schema.Message{
			Role:    schema.RoleType(message.Role),
			Content: message.Content,
		})
	}
	messages = append(messages, &schema.Message{
		Role:    schema.User,
		Content: content,
	})
	return messages
}

func (s *ApplicationService) streamFailed(ctx context.Context, send SendFunc, runID int64, cause error) error {
	logs.CtxErrorf(ctx, "[StreamChat] %v", cause)
	if runID > 0 {
		if stepErr := s.ConversationSVC.StepRunRecordFailed(ctx, runID, cause.Error()); stepErr != nil {
			logs.CtxErrorf(ctx, "[StreamChat] mark run %d failed: %v", runID, stepErr)
		}
	}
	if sendErr := send(EventChatFailed, map[string]any{
		"msg": cause.Error(),
	}); sendErr != nil {
		return sendErr
	}
	return send(EventStreamDone, map[string]any{})
}

func buildRunSnapshot(modelDO *modelEntity.Model, providerDO *modelEntity.Provider, conversationDO *conversationEntity.Conversation, content string, history []*conversationEntity.Message) string {
	historyRefs := make([]map[string]any, 0, len(history))
	for _, message := range history {
		historyRefs = append(historyRefs, map[string]any{
			"message_id": message.ID,
			"run_id":     message.RunID,
			"role":       string(message.Role),
			"created_at": message.CreatedAt,
		})
	}
	snapshot, err := json.Marshal(map[string]any{
		"model":           modelDO.Name,
		"provider":        providerDO.Name,
		"conversation_id": conversationDO.ID,
		"section_id":      conversationDO.SectionID,
		"system_prompt":   systemPrompt,
		"content":         content,
		"history_rounds":  historyRounds,
		"history_count":   len(history),
		"history":         historyRefs,
	})
	if err != nil {
		return "{}"
	}
	return string(snapshot)

}

func (s *ApplicationService) resolveModelWithProvider(ctx context.Context, modelID int64) (*modelEntity.Model, *modelEntity.Provider, error) {
	modelDO, err := s.ModelSVC.GetModel(ctx, modelID)
	if err != nil {
		return nil, nil, errorx.New(errno.ErrModelNotFoundCode)
	}
	if modelDO.Status != modelEntity.ModelStatusEnabled {
		return nil, nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", fmt.Sprintf("model %q is disabled", modelDO.Name)))
	}
	providerDO, err := s.ModelSVC.GetProvider(ctx, modelDO.ProviderID)
	if err != nil {
		return nil, nil, errorx.New(errno.ErrProviderNotFoundCode)
	}
	if providerDO.Status != modelEntity.ProviderStatusEnabled {
		return nil, nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", fmt.Sprintf("provider %q is disabled", providerDO.Name)))
	}
	return modelDO, providerDO, nil
}
func checkParams(_ context.Context, req *chat.StreamChatRequest) error {
	if req.GetConversationID() <= 0 {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "conversation id is required"))
	}
	if strings.TrimSpace(req.GetContent()) == "" {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "content is required"))
	}
	return nil
}
