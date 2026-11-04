package conversation

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/api/model/conversation"
	"github.com/KurobaKaitou/minicoze/backend/api/model/pricing"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	singleagent "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	conv "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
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

func (s *ApplicationService) ListTrajectory(ctx context.Context, req *conversation.ListTrajectoryRequest) (resp *conversation.ListTrajectoryResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	sectionOnly := true
	if req.CurrentSectionOnly != nil {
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
			MessageID:   messageDO.ID,
			Role:        string(messageDO.Role),
			Content:     messageDO.Content,
			MessageType: string(messageDO.MessageType),
			CreatedAt:   messageDO.CreatedAt,
			Ext:         messageDO.Ext,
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

func (s *ApplicationService) ListTrajectorySpans(ctx context.Context, req *conversation.ListTrajectorySpansRequest) (resp *conversation.ListTrajectorySpansResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if _, err := s.DomainSVC.GetOwnedRun(ctx, req.GetRunID(), uid); err != nil {
		return nil, err
	}
	spanDOs, err := s.DomainSVC.ListRunSpans(ctx, req.GetRunID(), int(req.GetLimit()))
	if err != nil {
		return nil, err
	}
	return &conversation.ListTrajectorySpansResponse{
		Code: 0,
		Data: slices.Transform(spanDOs, spanDo2To),
	}, nil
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
	if runDO.Cost > 0 {
		cost := runDO.Cost
		run.Cost = &cost
	}
	if runDO.ModelPricing != nil {
		input, output, cacheRead := runDO.ModelPricing.Input, runDO.ModelPricing.Output, runDO.ModelPricing.CacheRead
		run.Pricing = &pricing.ModelPricing{
			Input:     &input,
			Output:    &output,
			CacheRead: &cacheRead,
		}
	}
	if runDO.Usage != nil {
		inputTokens, outputTokens := runDO.Usage.InputTokens, runDO.Usage.OutputTokens
		run.InputTokens = &inputTokens
		run.OutputTokens = &outputTokens
		if runDO.Usage.CacheReadTokens > 0 {
			cacheReadTokens := runDO.Usage.CacheReadTokens
			run.CacheReadTokens = &cacheReadTokens
		}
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
			MessageID:   messageDO.ID,
			Role:        string(messageDO.Role),
			MessageType: string(messageDO.MessageType),
			Content:     messageDO.Content,
			CreatedAt:   messageDO.CreatedAt,
		}
		if messageDO.Ext != "" {
			msg.Ext = &messageDO.Ext
		}
		if messageDO.ReasoningContent != "" {
			reasoning := messageDO.ReasoningContent
			msg.ReasoningContent = &reasoning
		}
		run.Messages = append(run.Messages, msg)
	}
	return run
}

func spanDo2To(spanDO *entity.Span) *conversation.SpanInfo {
	if spanDO == nil {
		return nil
	}
	spanInfo := &conversation.SpanInfo{
		SpanID:           spanDO.ID,
		RunID:            spanDO.RunID,
		ParentSpanID:     &spanDO.ParentSpanID,
		SpanType:         string(spanDO.SpanType),
		Name:             spanDO.Name,
		Status:           string(spanDO.Status),
		StartAt:          spanDO.StartAt,
		EndAt:            spanDO.EndAt,
		DurationMs:       spanDO.DurationMs,
		PromptTokens:     &spanDO.PromptTokens,
		CompletionTokens: &spanDO.CompletionTokens,
	}
	if spanDO.Meta != "" {
		spanInfo.Meta = &spanDO.Meta
	}
	return spanInfo
}
