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
	singleagent "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	conversationService "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	knowledgeService "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/service"
	modelEntity "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	pluginService "github.com/KurobaKaitou/minicoze/backend/domain/plugin/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/llm"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
	"github.com/KurobaKaitou/minicoze/backend/infra/toolcall"
	"github.com/KurobaKaitou/minicoze/backend/pkg/conv"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/ternary"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
	"github.com/cloudwego/hertz/pkg/common/json"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	ConversationSVC conversationService.ConversationService
	ModelSVC        modelmgr.ModelService
	SingleAgentSVC  singleagent.SingleAgentService
	PluginSVC       pluginService.PluginService
	KnowledgeSVC    knowledgeService.KnowledgeService
	Executor        oparser.Executor
}
type SendFunc func(event string, data any) error

const (
	streamTimeout        = 10 * time.Minute
	systemPrompt         = "You are a helpful assistant!"
	defaultMaxToolRounds = 6
	toolRoundLimitTip    = "\n\n(已达到工具调用轮次上限,先给你目前结果)"
)

type chatTarget struct {
	conversationDO *conversationEntity.Conversation
	modelID        int64
	systemPrompt   string
	historyRounds  int

	temperature         *float64
	topP                *float64
	maxCompletionTokens *int64
	knowledgeIDs        []int64
	spaceID             int64

	bindings []*toolcall.Binding
}

type loopOutcome struct {
	Content      strings.Builder
	Reasoning    strings.Builder
	Usage        *conversationEntity.Usage
	FirstTokenAt int64

	// 新增：本 run 产生的工具消息（function_call + tool_response，按时间顺序）
	ToolMessages []*conversationEntity.Message
}

type toolCallOutcome struct {
	Text       string
	CallName   string
	ToolName   string
	PluginName string
	Status     int
	CostMS     int64
	ErrMsg     string
}

func (s *ApplicationService) StreamChat(ctx context.Context, req *chat.StreamChatRequest, send SendFunc) (resp *chat.StreamChatResponse, err error) {
	if checkErr := checkParams(ctx, req); checkErr != nil {
		return nil, checkErr
	}
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	content := strings.TrimSpace(req.GetContent())

	target, err := s.resolveTarget(ctx, uid, req.GetConversationID(), req.GetAgentID(), req.GetDraftMode(), req.GetVersionID())
	if err != nil {
		return nil, err
	}
	conversationDO := target.conversationDO
	modelDO, providerDO, err := s.resolveModelWithProvider(ctx, target.modelID)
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

	history, err := s.ConversationSVC.AssembleHistory(ctx, conversationDO, target.historyRounds)
	if err != nil {
		return resp, s.streamFailed(ctx, send, 0, fmt.Errorf("assemble history: %w", err))
	}

	run, err := s.ConversationSVC.CreateRunRecord(ctx, &conversationEntity.Run{
		ConversationID: conversationDO.ID,
		AgentID:        conversationDO.AgentID,
		ModelID:        modelDO.ID,
		UserID:         uid,
		SpaceID:        target.spaceID,
		CreatorID:      uid,
		ChatRequest:    buildRunSnapshot(modelDO, providerDO, conversationDO, target.systemPrompt, content, target.historyRounds, history),
	})
	if err != nil {
		return nil, s.streamFailed(ctx, send, 0, fmt.Errorf("create run record: %w", err))
	}
	runID := run.ID

	runStart := time.Now().UnixMilli()
	spans := newSpanCollector(runID, target.spaceID, modelDO.DisplayName)
	defer spans.flush(ctx, s.ConversationSVC)

	if err = s.ConversationSVC.StepRunRecordInProgress(ctx, runID); err != nil {
		return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("step run in progress: %w", err))
	}

	userModelContent, err := serialize2ModelContent(schema.User, content)
	if err != nil {
		return resp, s.streamFailed(ctx, send, runID, err)
	}

	userMessage, err := s.ConversationSVC.CreateMessage(ctx, conversationService.CreateMessageParams{
		ConversationID: conversationDO.ID,
		AgentID:        conversationDO.AgentID,
		RunID:          runID,
		Role:           conversationEntity.MessageRoleUser,
		Content:        content,
		UserID:         uid,
		MessageType:    conversationEntity.MessageTypeQuestion,
		ModelContent:   userModelContent,
	})
	if err != nil {
		return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("create user message: %w", err))
	}

	chatModel, err := llm.BuildChatModel(ctx, llm.BuildParams{
		Protocol:            providerDO.Protocol,
		BaseURL:             providerDO.BaseURL,
		APIKey:              providerDO.APIKey,
		Model:               modelDO.Name,
		Temperature:         target.temperature,
		TopP:                target.topP,
		MaxCompletionTokens: target.maxCompletionTokens,
	})
	if err != nil {
		return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("build chat model: %w", err))
	}

	messages := toSchemaMessage(target.systemPrompt, history, userMessage.Content)

	// RAG Retrieve
	var recall *knowledgeService.ChatRetrieveResult
	recallStatusCode := int32(0)
	if len(target.knowledgeIDs) > 0 {
		recallStart := time.Now().UnixMilli()
		recallResult, recallErr := s.KnowledgeSVC.RetrieveForChat(ctx, knowledgeService.ChatRetrieveParams{
			KnowledgeIDs: target.knowledgeIDs,
			Query:        content,
		})
		recallEnd := time.Now().UnixMilli()
		recallStatus := conversationEntity.SpanStatusOK
		recallMeta := map[string]any{
			"knowledge_ids": target.knowledgeIDs,
			"citations":     0,
		}
		switch {
		case recallErr != nil:
			recallStatus = conversationEntity.SpanStatusError
			recallMeta["error"] = truncateForMeta(recallErr.Error(), 300)
		case recallResult != nil:
			recallMeta["citations"] = len(recallResult.Citations)
			recallMeta["timings_ms"] = recallResult.TimingsMs
			recallMeta["overlap"] = recallResult.Overlap
			recallMeta["filtered"] = recallResult.Filtered
			recallMeta["min_rerank"] = recallResult.MinRerank
			if recallResult.RerankError != "" {
				recallStatus = conversationEntity.SpanStatusDegraded
				recallMeta["rerank_error"] = truncateForMeta(recallResult.RerankError, 300)
			}
			if len(recallResult.Degraded) > 0 {
				recallStatus = conversationEntity.SpanStatusDegraded
				recallMeta["degraded"] = recallResult.Degraded
			}
		}
		spans.addRetrieveSpan(recallStart, recallEnd, recallStatus, recallMeta)
		if recallErr != nil {
			recallStatusCode = 1
			logs.CtxWarnf(ctx, "[chat] knowledge retrieve failed, degrade to plain chat: %v", recallErr)
		} else {
			recall = recallResult
			if len(recall.Citations) > 0 {
				messages = injectKnowledgeContext(messages, recall.Citations)
				if cardBody := buildKnowledgeRecallContent(recall, recallStatusCode); cardBody != "" {
					if _, cardErr := s.ConversationSVC.CreateMessage(ctx, conversationService.CreateMessageParams{
						ConversationID: conversationDO.ID,
						AgentID:        conversationDO.AgentID,
						RunID:          runID,
						Role:           conversationEntity.MessageRoleAssistant,
						UserID:         uid,
						MessageType:    conversationEntity.MessageTypeKnowledge,
						Content:        cardBody,
					}); cardErr != nil {
						logs.CtxWarnf(ctx, "[chat] create knowledge recall message failed: %v", cardErr)
					}
				}
				if sendErr := send(EventKnowledgeRecall, map[string]any{
					"run_id":     fmt.Sprintf("%d", runID),
					"query":      recall.Query,
					"citations":  recall.Citations,
					"timings_ms": recall.TimingsMs,
					"overlap":    recall.Overlap,
					"status":     recallStatusCode,
				}); sendErr != nil {
					logs.CtxWarnf(ctx, "[chat] send knowledge recall event failed: %v", sendErr)
				}
			}
		}
	}

	if len(target.bindings) > 0 {
		toolCallingModel, bindErr := chatModel.WithTools(toolcall.ToolInfos(target.bindings))
		if bindErr != nil {
			logs.CtxWarnf(ctx, "[chat] WithTools failed, fallback to plain chat: %v", bindErr)
			target.bindings = nil
		} else {
			chatModel = toolCallingModel
		}
	}

	streamCtx, cancel := context.WithTimeout(ctx, streamTimeout)
	defer cancel()

	outcome, loopErr := s.runReActLoop(streamCtx, send, runID, chatModel, messages, target.bindings, spans)
	if loopErr != nil {
		spans.addRunSpan(runStart, time.Now().UnixMilli(), conversationEntity.SpanStatusError,
			map[string]any{"error": truncateForMeta(loopErr.Error(), 500)})
		return resp, s.streamFailed(ctx, send, runID, loopErr)
	}

	for _, toolMessage := range outcome.ToolMessages {
		toolMessage.ConversationID = conversationDO.ID
		toolMessage.AgentID = conversationDO.AgentID
		toolMessage.UserID = uid
		if _, err = s.ConversationSVC.CreateMessage(ctx, conversationService.CreateMessageParams{
			ConversationID: conversationDO.ID,
			AgentID:        conversationDO.AgentID,
			RunID:          runID,
			UserID:         uid,
			Role:           toolMessage.Role,
			Content:        toolMessage.Content,
			MessageType:    toolMessage.MessageType,
			ModelContent:   toolMessage.ModelContent,
			Ext:            toolMessage.Ext,
		}); err != nil {
			return resp, s.streamFailed(ctx, send, runID, fmt.Errorf("create tool message: %w", err))
		}
	}

	full, reasoning := outcome.Content, outcome.Reasoning
	usage, firstTokenAt := outcome.Usage, outcome.FirstTokenAt

	assistantModelContent, err := serialize2ModelContent(schema.Assistant, full.String())
	if err != nil {
		return resp, s.streamFailed(ctx, send, runID, err)
	}

	assistantMessage, err := s.ConversationSVC.CreateMessage(ctx, conversationService.CreateMessageParams{
		ConversationID: conversationDO.ID,
		AgentID:        conversationDO.AgentID,
		RunID:          runID,
		Role:           conversationEntity.MessageRoleAssistant,
		Content:        full.String(),
		UserID:         uid,
		Reasoning:      reasoning.String(),
		MessageType:    conversationEntity.MessageTypeAnswer,
		MetaInfo:       buildRetrievalMetaInfo(target.knowledgeIDs, recall, recallStatusCode),
		ModelContent:   assistantModelContent,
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

	pricing := conversationEntity.ModelPricing{
		Input:     modelDO.Pricing.Input,
		Output:    modelDO.Pricing.Output,
		CacheRead: modelDO.Pricing.CacheRead,
	}

	cost := conversationEntity.CostMicroUSD(usage, pricing)

	var pricingSnapshot *conversationEntity.ModelPricing
	if pricing.Priced() {
		pricingSnapshot = &pricing
	}

	if err = s.ConversationSVC.StepRunRecordCompleted(ctx, runID, firstTokenAt, usage, cost, pricingSnapshot); err != nil {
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

func (s *ApplicationService) resolveTarget(ctx context.Context, userID, conversationID, agentID int64, draftMode bool, versionID int64) (*chatTarget, error) {
	if versionID > 0 {
		return s.resolveAgentVersionTarget(ctx, agentID, versionID, conversationID, userID)
	}
	if agentID > 0 {
		return s.resolveAgentTarget(ctx, agentID, userID, draftMode)
	}
	return s.resolveConversationTarget(ctx, conversationID, userID, draftMode)
}

func serialize2ModelContent(roleType schema.RoleType, content string) (string, error) {
	messageRaw := &schema.Message{Role: roleType, Content: content}
	serializedModelContent, err := json.Marshal(messageRaw)
	return string(serializedModelContent), err
}

func resolveAgentPrompt(prompt string) string {
	if strings.TrimSpace(prompt) == "" {
		return systemPrompt
	}
	return prompt
}

// resolveHistoryRounds 0 表示不带历史(前端语义);负数等非法值退回默认轮数。
func resolveHistoryRounds(rounds int64) int {
	if rounds <= 0 {
		return 0
	}
	return int(rounds)
}

func toSchemaMessage(systemPrompt string, history []*conversationEntity.Message, content string) []*schema.Message {
	messages := make([]*schema.Message, 0, len(history)+2)
	messages = append(messages, &schema.Message{Role: schema.System, Content: systemPrompt})

	for _, message := range historyPairs(history) {
		if message.ModelContent != "" {
			var restored schema.Message
			if err := json.Unmarshal([]byte(message.ModelContent), &restored); err == nil {
				restored.ReasoningContent = "" // 历史不带思考过程，省 token
				messages = append(messages, &restored)
				continue
			}
			// 解析失败不 skip —— 落到下面的纯文本兜底，别把上下文整条丢了
		}
		if message.Content == "" {
			continue
		}
		messages = append(messages, &schema.Message{
			Role:    schema.RoleType(message.Role),
			Content: message.Content,
		})
	}

	messages = append(messages, &schema.Message{Role: schema.User, Content: content})
	return messages
}

func historyPairs(history []*conversationEntity.Message) []*conversationEntity.Message {
	need := make(map[string]struct{}, len(history)) // fc 声明要调的
	have := make(map[string]struct{}, len(history)) // tr 实际回了的
	for _, m := range history {
		switch m.MessageType {
		case conversationEntity.MessageTypeFunctionCall:
			for _, id := range callIDsOf(m) {
				need[id] = struct{}{}
			}
		case conversationEntity.MessageTypeToolResponse:
			if id := callIDOf(m); id != "" {
				have[id] = struct{}{}
			}
		}
	}

	out := make([]*conversationEntity.Message, 0, len(history))
	for _, m := range history {
		switch m.MessageType {
		case conversationEntity.MessageTypeFunctionCall:
			ids := callIDsOf(m)
			if len(ids) == 0 {
				continue // 连自己声明了啥都读不出来，不敢用
			}
			complete := true
			for _, id := range ids {
				if _, hit := have[id]; !hit {
					complete = false
					break
				}
			}
			if !complete {
				continue // 有 call 没回 → 整条丢弃
			}
			out = append(out, m)
		case conversationEntity.MessageTypeToolResponse:
			if _, hit := need[callIDOf(m)]; !hit {
				continue // 没有对应的 function_call → 丢弃
			}
			out = append(out, m)
		default:
			out = append(out, m)
		}
	}
	return out
}

func callIDsOf(m *conversationEntity.Message) []string {
	var ext struct {
		CallIDs []string `json:"call_ids"`
	}
	_ = json.Unmarshal([]byte(m.Ext), &ext)
	return ext.CallIDs
}

func callIDOf(m *conversationEntity.Message) string {
	var ext struct {
		CallID string `json:"call_id"`
	}
	_ = json.Unmarshal([]byte(m.Ext), &ext)
	return ext.CallID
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

func buildRunSnapshot(modelDO *modelEntity.Model, providerDO *modelEntity.Provider, conversationDO *conversationEntity.Conversation, systemPrompt, content string, rounds int, history []*conversationEntity.Message) string {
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
		"agent_id":        conversationDO.AgentID,
		"section_id":      conversationDO.SectionID,
		"system_prompt":   systemPrompt,
		"content":         content,
		"history_rounds":  rounds,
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

func (s *ApplicationService) resolveAgentTarget(ctx context.Context, agentID int64, userID int64, draftMode bool) (*chatTarget, error) {
	draftDO, err := s.SingleAgentSVC.GetRunnableAgent(ctx, agentID, userID, draftMode)
	if err != nil {
		return nil, err
	}
	modelID, err := conv.StrToInt64(draftDO.ModelInfo.ModelID)
	if err != nil || modelID <= 0 {
		return nil, errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "agent has no valid model bound, please pick a model in agent IDE"))
	}
	conversationDO, exist, err := s.ConversationSVC.GetConversationByAgent(ctx, agentID, userID)
	if err != nil {
		return nil, err
	}
	if !exist {
		conversationDO, err = s.ConversationSVC.CreateConversation(ctx, conversationService.CreateConversationParams{
			CreatorID: userID,
			ModelID:   modelID,
			Name:      draftDO.Name,
			AgentID:   agentID,
		})
		if err != nil {
			createErr := err
			retryDO, retryExists, retryErr := s.ConversationSVC.GetConversationByAgent(ctx, agentID, userID)
			if retryErr != nil {
				return nil, retryErr
			}
			if !retryExists {
				return nil, createErr
			}
			conversationDO = retryDO
		}
	}
	bindings, bindErr := s.loadBindings(ctx, draftDO.Plugin)
	if err != nil {
		logs.CtxErrorf(ctx, "[chat] agent %d load bindings failed: %v", agentID, bindErr)
	}
	return &chatTarget{
		conversationDO:      conversationDO,
		modelID:             modelID,
		systemPrompt:        resolveAgentPrompt(draftDO.Prompt),
		historyRounds:       resolveHistoryRounds(draftDO.ModelInfo.ContextRounds),
		temperature:         ternary.IFElse(draftDO.ModelInfo.Temperature == 0, nil, &draftDO.ModelInfo.Temperature),
		topP:                ternary.IFElse(draftDO.ModelInfo.TopP == 0, nil, &draftDO.ModelInfo.TopP),
		maxCompletionTokens: ternary.IFElse(draftDO.ModelInfo.MaxTokens == 0, nil, &draftDO.ModelInfo.MaxTokens),
		knowledgeIDs:        parseKnowledgeIDs(draftDO.Knowledge),
		spaceID:             draftDO.SpaceID,
		bindings:            bindings,
	}, nil
}

func (s *ApplicationService) resolveConversationTarget(ctx context.Context, conversationID int64, userID int64, draftMode bool) (*chatTarget, error) {
	conversationDO, err := s.ConversationSVC.GetConversation(ctx, conversationID, userID)
	if err != nil {
		return nil, err
	}
	if conversationDO.AgentID > 0 {
		return s.resolveAgentTarget(ctx, conversationDO.AgentID, userID, draftMode)
	}
	// 裸模型会话(不绑定智能体)的对话页已下线,会话必须归属于某个智能体
	return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "conversation is not bound to any agent"))

}

func (s *ApplicationService) loadBindings(ctx context.Context, agentPluginJson string) ([]*toolcall.Binding, error) {
	raw := strings.TrimSpace(agentPluginJson)
	if raw == "" || raw == "null" || raw == "[]" {
		return nil, nil
	}
	var ids []int64
	if err := json.Unmarshal([]byte(raw), &ids); err != nil {
		return nil, fmt.Errorf("parse agent plugin field %q: %w", raw, err)
	}
	pluginDOs, err := s.PluginSVC.GetPlugins(ctx, ids)
	if err != nil {
		return nil, err
	}
	var bindings []*toolcall.Binding
	for _, pluginDO := range pluginDOs {
		bindings = append(bindings, toolcall.BuildBindings(pluginDO, s.Executor)...)
	}
	return bindings, nil
}

func (s *ApplicationService) runReActLoop(ctx context.Context, send SendFunc, runID int64, chatModel model.ToolCallingChatModel, messages []*schema.Message, bindings []*toolcall.Binding, spans *spanCollector) (*loopOutcome, error) {
	outcome := &loopOutcome{}
	toolNameMaps := toolcall.IndexByName(bindings)
	for round := range defaultMaxToolRounds {
		roundStart := time.Now().UnixMilli()
		roundUsage := &conversationEntity.Usage{}
		respReader, err := chatModel.Stream(ctx, messages)
		if err != nil {
			return nil, fmt.Errorf("stream chat model: %w", err)
		}
		var chunks []*schema.Message
		for {
			chunk, recvErr := respReader.Recv()
			if errors.Is(recvErr, io.EOF) {
				break
			}
			if recvErr != nil {
				respReader.Close()
				spans.addLLMSpan(roundStart, time.Now().UnixMilli(), roundUsage, conversationEntity.SpanStatusError,
					map[string]any{"round": round, "error": truncateForMeta(recvErr.Error(), 300)})
				return nil, fmt.Errorf("read chunk: %w", recvErr)
			}
			chunks = append(chunks, chunk)

			if outcome.FirstTokenAt == 0 && (chunk.ReasoningContent != "" || chunk.Content != "") {
				outcome.FirstTokenAt = time.Now().UnixMilli()
			}
			if chunk.ReasoningContent != "" {
				outcome.Reasoning.WriteString(chunk.ReasoningContent)
				if sendErr := send(EventReasoningDelta, map[string]any{
					"id":      fmt.Sprintf("%d", runID),
					"content": chunk.ReasoningContent,
				}); sendErr != nil {
					respReader.Close()
					spans.addLLMSpan(roundStart, time.Now().UnixMilli(), roundUsage, conversationEntity.SpanStatusError,
						map[string]any{"round": round, "error": truncateForMeta(sendErr.Error(), 300)})
					return nil, fmt.Errorf("write reasoning delta: %w", sendErr)
				}
			}
			if chunk.Content != "" {
				outcome.Content.WriteString(chunk.Content)
				if sendErr := send(EventMessageDelta, map[string]any{
					"id":      fmt.Sprintf("%d", runID),
					"content": chunk.Content,
				}); sendErr != nil {
					respReader.Close()
					spans.addLLMSpan(roundStart, time.Now().UnixMilli(), roundUsage, conversationEntity.SpanStatusError,
						map[string]any{"round": round, "error": truncateForMeta(sendErr.Error(), 300)})
					return nil, fmt.Errorf("write content delta: %w", sendErr)
				}
			}
			if chunk.ResponseMeta != nil && chunk.ResponseMeta.Usage != nil {
				u := chunk.ResponseMeta.Usage
				if outcome.Usage == nil {
					outcome.Usage = &conversationEntity.Usage{}
				}
				outcome.Usage.InputTokens += int64(u.PromptTokens)
				outcome.Usage.OutputTokens += int64(u.CompletionTokens)
				outcome.Usage.CacheReadTokens += int64(u.PromptTokenDetails.CachedTokens)

				roundUsage.InputTokens += int64(u.PromptTokens)
				roundUsage.OutputTokens += int64(u.CompletionTokens)
				roundUsage.CacheReadTokens += int64(u.PromptTokenDetails.CachedTokens)
			}
		}
		respReader.Close()
		spans.addLLMSpan(roundStart, time.Now().UnixMilli(), roundUsage, conversationEntity.SpanStatusOK, map[string]any{"round": round, "cache_read_tokens": roundUsage.CacheReadTokens})
		full, concatErr := schema.ConcatMessages(chunks)
		if concatErr != nil {
			return nil, fmt.Errorf("concat stream chunks: %w", concatErr)
		}

		if len(full.ToolCalls) == 0 || len(bindings) == 0 {
			return outcome, nil
		}

		messages = append(messages, full)

		functionCallModelContent, err := json.Marshal(full)
		if err != nil {
			return nil, fmt.Errorf("marshal function_call model_content: %w", err)
		}

		callIDs := slices.Transform(full.ToolCalls, func(toolCall schema.ToolCall) string {
			return toolCall.ID
		})

		functionCallView, _ := json.Marshal(full.ToolCalls)
		functionCallExt, _ := json.Marshal(map[string]any{
			"call_ids": callIDs,
			"round":    round,
		})

		outcome.ToolMessages = append(outcome.ToolMessages, &conversationEntity.Message{
			RunID:        runID,
			Role:         conversationEntity.MessageRoleAssistant,
			MessageType:  conversationEntity.MessageTypeFunctionCall,
			Content:      string(functionCallView),
			ModelContent: string(functionCallModelContent),
			Ext:          string(functionCallExt),
		})

		for _, toolCall := range full.ToolCalls {
			toolStart := time.Now().UnixMilli()
			callOut := s.invokeTool(ctx, send, toolCall, toolNameMaps, toolcall.Names(bindings))
			spans.addToolSpan(toolStart, time.Now().UnixMilli(), toolCall.Function.Name, toolSpanStatus(callOut.ErrMsg), map[string]any{
				"call_id":    toolCall.ID,
				"tool_name":  callOut.ToolName,
				"plugin":     callOut.PluginName,
				"cost_ms":    callOut.CostMS,
				"status":     callOut.Status,
				"arguments":  truncateForMeta(toolCall.Function.Arguments, 200),
				"output_len": len(callOut.Text),
			})
			toolMsg := &schema.Message{
				Role:       schema.Tool,
				ToolCallID: toolCall.ID,
				Content:    callOut.Text,
			}
			messages = append(messages, toolMsg)
			toolCallResponseModelContent, mcErr := json.Marshal(toolMsg)
			if mcErr != nil {
				return nil, fmt.Errorf("marshal tool_response model_content: %w", mcErr)
			}

			toolCallResponseExt, _ := json.Marshal(map[string]any{
				"call_id":       toolCall.ID,
				"tool_name":     callOut.ToolName,
				"plugin":        callOut.PluginName,
				"status":        callOut.Status,
				"cost_ms":       callOut.CostMS,
				"plugin_status": ternary.IFElse(callOut.ErrMsg != "", "fail", "success"),
			})

			outcome.ToolMessages = append(outcome.ToolMessages, &conversationEntity.Message{
				RunID:        runID,
				Role:         conversationEntity.MessageRoleAssistant,
				MessageType:  conversationEntity.MessageTypeToolResponse,
				Content:      callOut.Text,
				ModelContent: string(toolCallResponseModelContent),
				Ext:          string(toolCallResponseExt),
			})
		}
	}
	outcome.Content.WriteString(toolRoundLimitTip)
	_ = send(EventMessageDelta, map[string]any{
		"id":      fmt.Sprintf("%d", runID),
		"content": toolRoundLimitTip,
	})
	return outcome, nil
}

func (s *ApplicationService) invokeTool(ctx context.Context, send SendFunc, tc schema.ToolCall, toolNameMaps map[string]*toolcall.Binding, availableToolNames string) toolCallOutcome {
	callName := tc.Function.Name
	args := tc.Function.Arguments

	outcome := toolCallOutcome{Text: callName, CallName: tc.Function.Name}

	b, ok := toolNameMaps[outcome.CallName]

	callPayload := map[string]any{
		"tool_call_id": tc.ID,
		"call_name":    callName,
		"arguments":    args,
	}
	if ok {
		callPayload["tool_name"] = b.ToolDO.Name
		callPayload["plugin_name"] = b.PluginName
	}
	if sendErr := send(EventToolCall, callPayload); sendErr != nil {
		logs.CtxWarnf(ctx, "[tool] send tool.call failed: %v", sendErr)
	}

	if !ok {
		outcome.Text = fmt.Sprintf("tool %q not exist. current available tool: %s", callName, availableToolNames)
		_ = send(EventToolResult, map[string]any{
			"tool_call_id": tc.ID,
			"call_name":    callName,
			"result":       outcome.Text,
		})
		return outcome
	}
	outcome.ToolName = b.ToolDO.Name
	outcome.PluginName = b.PluginName

	res := b.Invoke(ctx, args)
	outcome.Text = res.Text
	outcome.Status = res.Status
	outcome.CostMS = res.CostMS
	outcome.ErrMsg = res.ErrMsg

	resultPayload := map[string]any{
		"tool_call_id": tc.ID,
		"call_name":    callName,
		"tool_name":    outcome.ToolName,
		"plugin_name":  outcome.PluginName,
		"status":       outcome.Status,
		"cost_ms":      outcome.CostMS,
		"result":       outcome.Text,
	}
	if outcome.ErrMsg != "" {
		resultPayload["error"] = outcome.ErrMsg
	}
	if sendErr := send(EventToolResult, resultPayload); sendErr != nil {
		logs.CtxWarnf(ctx, "[tool] send tool.call result failed: %v", sendErr)
	}
	return outcome
}

func (s *ApplicationService) resolveAgentVersionTarget(ctx context.Context, agentID, versionID, conversationID, userID int64) (*chatTarget, error) {
	versionDO, _, err := s.SingleAgentSVC.GetRunnableVersion(ctx, agentID, versionID, userID)
	if err != nil {
		return nil, err
	}
	modelID, err := conv.StrToInt64(versionDO.ModelInfo.ModelID)
	if err != nil || modelID <= 0 {
		return nil, errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "agent version has no valid model found"))
	}
	var conversationDO *conversationEntity.Conversation
	if conversationID > 0 {
		conversationDO, err = s.ConversationSVC.GetConversation(ctx, conversationID, userID)
		if err != nil {
			return nil, err
		}
	} else {
		conversationDO, err = s.ConversationSVC.CreateConversation(ctx, conversationService.CreateConversationParams{
			CreatorID: userID,
			ModelID:   modelID,
			Name:      versionDO.Name,
			AgentID:   agentID,
		})
		if err != nil {
			return nil, err
		}
	}
	bindings, bindErr := s.loadBindings(ctx, versionDO.Plugin)
	if bindErr != nil {
		logs.CtxErrorf(ctx, "[chat] agent %d version %d load bindings failed: %v", agentID, versionID, bindErr)
	}
	return &chatTarget{
		conversationDO:      conversationDO,
		modelID:             modelID,
		systemPrompt:        resolveAgentPrompt(versionDO.Prompt),
		historyRounds:       resolveHistoryRounds(versionDO.ModelInfo.ContextRounds),
		temperature:         &versionDO.ModelInfo.Temperature,
		topP:                &versionDO.ModelInfo.TopP,
		maxCompletionTokens: &versionDO.ModelInfo.MaxTokens,
		knowledgeIDs:        parseKnowledgeIDs(versionDO.Knowledge),
		spaceID:             versionDO.SpaceID,
		bindings:            bindings,
	}, nil
}

func checkParams(_ context.Context, req *chat.StreamChatRequest) error {
	if req.GetConversationID() <= 0 && req.GetAgentID() <= 0 {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "either conversation_id or agent_id is required"))
	}
	if strings.TrimSpace(req.GetContent()) == "" {
		return errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "content is required"))
	}
	return nil
}
