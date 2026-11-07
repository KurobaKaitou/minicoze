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

func NewAgentPublishRepo(db *gorm.DB) AgentPublishRepository {
	return dal.NewAgentPublishDAO(db)
}

type AgentDraftRepository interface {
	Create(ctx context.Context, draftDO *entity.AgentDraft) error
	GetByAgentID(ctx context.Context, agentID int64) (*entity.AgentDraft, error)
	ListBySpace(ctx context.Context, spaceID int64) ([]*entity.AgentDraft, error)
	Update(ctx context.Context, draftDO *entity.AgentDraft) error
	Delete(ctx context.Context, agentID int64) error
}

type AgentPublishRepository interface {
	Publish(ctx context.Context, agentPublishDO *entity.AgentPublish, version string) error
	ListHistory(ctx context.Context, agentID int64) ([]*entity.AgentPublish, error)
	GetLatestOnlineVersion(ctx context.Context, agentID int64) (string, bool, error)
	GetVersion(ctx context.Context, agentID int64, version string) (*entity.AgentDraft, bool, error)
	GetVersionByID(ctx context.Context, versionID int64) (*entity.AgentDraft, bool, error)
	ListVersions(ctx context.Context, agentID int64) ([]*entity.AgentVersionInfo, error)
	GetVersionInfoByID(ctx context.Context, versionID int64) (*entity.AgentVersionInfo, bool, error)
}
