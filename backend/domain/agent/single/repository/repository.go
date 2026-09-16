package repository

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/internal/dal"
	"gorm.io/gorm"
)

func NewAgentDraftRepo(db *gorm.DB) AgentDraftRepository {
	return dal.NewAgentDraftDAO(db)
}

type AgentDraftRepository interface {
	Create(ctx context.Context, draftDO *entity.AgentDraft) error
	GetByAgentID(ctx context.Context, agentID int64) (*entity.AgentDraft, error)
	ListBySpace(ctx context.Context, spaceID int64) ([]*entity.AgentDraft, error)
	Update(ctx context.Context, draftDO *entity.AgentDraft) error
	Delete(ctx context.Context, agentID int64) error
}
