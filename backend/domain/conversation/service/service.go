package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
)

type CreateConversationParams struct {
	CreatorID int64
	ModelID   int64
	Name      string // 可空，默认「新对话」；前端通常取首条消息前 20 字
	AgentID   int64
}
type CreateMessageParams struct {
	ConversationID int64
	AgentID        int64
	RunID          int64
	Role           entity.MessageRole
	Content        string
	UserID         int64
	Reasoning      string
	MessageType    entity.MessageType
	ModelContent   string
	Ext            string
	MetaInfo       string
}

type ConversationService interface {
	// conversation
	CreateConversation(ctx context.Context, params CreateConversationParams) (*entity.Conversation, error)
	GetConversation(ctx context.Context, conversationID, userID int64) (*entity.Conversation, error)
	// ClearHistory 清空历史 = 用 IDGen 滚出新 section（O(1)，不删消息）
	ClearHistory(ctx context.Context, conversationID, userID int64) error

	// message
	CreateMessage(ctx context.Context, params CreateMessageParams) (*entity.Message, error)
	ListMessages(ctx context.Context, conversationID, userID int64, limit int) ([]*entity.Message, error)
	AssembleHistory(ctx context.Context, conversationDO *entity.Conversation, rounds int) ([]*entity.Message, error)
	GetOwnedMessage(ctx context.Context, messageID int64, userID int64) (*entity.Message, error)

	// run record
	CreateRunRecord(ctx context.Context, runDO *entity.Run) (*entity.Run, error)
	StepRunRecordInProgress(ctx context.Context, runID int64) error
	StepRunRecordCompleted(ctx context.Context, runID, firstTokenAt int64, usage *entity.Usage, cost int64, modelPricing *entity.ModelPricing) error
	StepRunRecordFailed(ctx context.Context, runID int64, lastErr string) error
	ListRuns(ctx context.Context, conversationID int64, userID int64, sectionOnly bool, limit int) ([]*entity.Run, error)
	ListMessagesByRunIDs(ctx context.Context, conversationID int64, userID int64, runIDs []int64) ([]*entity.Message, error)
	GetConversationByAgent(ctx context.Context, agentID int64, userID int64) (*entity.Conversation, bool, error)

	// 阶段 7：执行片段与成本聚合
	CreateRunSpans(ctx context.Context, spans []*entity.Span) error
	ListRunSpans(ctx context.Context, runID int64, limit int) ([]*entity.Span, error)
	CostSummary(ctx context.Context, params entity.CostSummaryParams) ([]entity.CostBucket, error)
	// GetOwnedRun 取 run 并校验归属（run → conversation → creator），spans 接口的鉴权入口
	GetOwnedRun(ctx context.Context, runID, userID int64) (*entity.Run, error)
}
