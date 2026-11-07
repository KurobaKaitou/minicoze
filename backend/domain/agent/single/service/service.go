package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/entity"
)

type CreateDraftParams struct {
	SpaceID     int64
	CreatorID   int64
	Name        string
	Description string
	IconURI     string
	ModelInfo   entity.ModelInfo
	Prompt      string
}

type UpdateDraftParams struct {
	AgentID         int64
	Name            *string
	Description     *string
	IconURI         *string
	ModelInfo       *entity.ModelInfo
	Prompt          *string
	OnboardingInfo  *entity.OnboardingInfo
	Plugin          *string
	Knowledge       *string
	Workflow        *string
	DatabaseConfig  *string
	ShortcutCommand *string
}

type PublishVersionParams struct {
	AgentID     int64
	Connectors  []string
	VersionDesc string
}

type SingleAgentService interface {
	CreateDraft(ctx context.Context, params CreateDraftParams) (*entity.AgentDraft, error)
	GetDraft(ctx context.Context, agentID, userID int64) (*entity.AgentDraft, error)
	ListDrafts(ctx context.Context, spaceID int64) ([]*entity.AgentDraft, error)
	UpdateDraft(ctx context.Context, params UpdateDraftParams, userID int64) (*entity.AgentDraft, error)
	DeleteDraft(ctx context.Context, agentID, userID int64) error
	PublishDraft(ctx context.Context, params PublishVersionParams, userID int64) (string, error)
	ListPublishHistory(ctx context.Context, agentID, userID int64) ([]*entity.AgentPublish, error)
	GetRunnableAgent(ctx context.Context, agentID int64, userID int64, draftMode bool) (*entity.AgentDraft, error)

	GetRunnableVersion(ctx context.Context, agentID, versionID, userID int64) (*entity.AgentDraft, *entity.AgentVersionInfo, error)
	ListVersions(ctx context.Context, agentID, userID int64) ([]*entity.AgentVersionInfo, error)
}
