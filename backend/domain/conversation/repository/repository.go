package repository

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/internal/dal"
	"gorm.io/gorm"
)

func NewConversationRepo(db *gorm.DB) ConversationRepository {
	return dal.NewConversationDAO(db)
}

func NewMessageRepo(db *gorm.DB) MessageRepository {
	return dal.NewMessageDAO(db)
}

func NewRunRepo(db *gorm.DB) RunRepository {
	return dal.NewRunDAO(db)
}

func NewSpanRepo(db *gorm.DB) SpanRepository {
	return dal.NewSpanDAO(db)
}

type ConversationRepository interface {
	Create(ctx context.Context, conversationDO *entity.Conversation) error
	GetByID(ctx context.Context, conversationID int64) (*entity.Conversation, error)
	UpdateSection(ctx context.Context, conversationID, newSectionID int64) error
	GetByAgentAndCreator(ctx context.Context, agentID, creatorID int64) (*entity.Conversation, bool, error)
}

type MessageRepository interface {
	GetByID(ctx context.Context, messageID int64) (*entity.Message, error)
	Create(ctx context.Context, messageDO *entity.Message) error
	BatchCreate(ctx context.Context, messageDOList []*entity.Message) error
	// ListByRunIDs 按 (created_at, id) 升序返回,保证 user 消息先于同轮的 assistant 消息
	ListByRunIDs(ctx context.Context, conversationID int64, runIDs []int64) ([]*entity.Message, error)
	// ListByConversation 返回指定 section 的消息,按 (created_at, id) 升序。
	ListByConversation(ctx context.Context, conversationID, sectionID int64, limit int) ([]*entity.Message, error)
}

type RunRepository interface {
	Create(ctx context.Context, runDO *entity.Run) error
	StepToInProgress(ctx context.Context, runID int64) error
	StepToCompleted(ctx context.Context, runID, firstTokenAt, cost int64, usage *entity.Usage, modelPricing *entity.ModelPricing) error
	StepToFailed(ctx context.Context, runID int64, lastErr string) error
	GetByID(ctx context.Context, runID int64) (*entity.Run, error)
	ListBySection(ctx context.Context, conversationID, sectionID int64, limit int) ([]*entity.Run, error)
	ListByConversation(ctx context.Context, conversationID int64, sectionID int64, limit int) ([]*entity.Run, error)
	CostSummary(ctx context.Context, params entity.CostSummaryParams) ([]entity.CostBucket, error)
}

type SpanRepository interface {
	CreateBatch(ctx context.Context, spans []*entity.Span) error
	ListByRun(ctx context.Context, runID int64, limit int) ([]*entity.Span, error)

	CreateNodeSpan(ctx context.Context, span *entity.Span) (int64, error)
	FinishSpan(ctx context.Context, spanID int64, startAt, endAt int64, status entity.SpanStatus, promptTokens, completionTokens int64, meta string) error
	ListByExecution(ctx context.Context, executionID int64) ([]*entity.Span, error)
}
