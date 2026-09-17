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

type ConversationRepository interface {
	Create(ctx context.Context, conversationDO *entity.Conversation) error
	GetByID(ctx context.Context, conversationID int64) (*entity.Conversation, error)
	ListByCreator(ctx context.Context, modelID, creatorID int64) ([]*entity.Conversation, error)
	Delete(ctx context.Context, conversationID int64) error
	UpdateSection(ctx context.Context, conversationID, newSectionID int64) error
	UpdateModel(ctx context.Context, conversationID int64, modelID int64) (*entity.Conversation, error)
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
	StepToCompleted(ctx context.Context, runID, firstTokenAt int64, usage *entity.Usage) error
	StepToFailed(ctx context.Context, runID int64, lastErr string) error
	GetByID(ctx context.Context, runID int64) (*entity.Run, error)
	ListBySection(ctx context.Context, conversationID, sectionID int64, limit int) ([]*entity.Run, error)
	ListByConversation(ctx context.Context, conversationID int64, sectionID int64, limit int) ([]*entity.Run, error)
}
