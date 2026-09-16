package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/entity"
)

type CreateDraftParams struct {
	SpaceID     int64
	Name        string
	Description string
	IconURI     string
	ModelInfo   entity.ModelInfo
	Prompt      string
}

type UpdateDraftParams struct {
	AgentID        int64
	OperatorID     int64
	Name           *string
	Description    *string
	IconURI        *string
	ModelInfo      *entity.ModelInfo
	Prompt         *string
	OnboardingInfo *entity.OnboardingInfo
	Plugin         *string
	Knowledge      *string
	Workflow       *string
	DatabaseConfig *string
}

type SingleAgentService interface {
	CreateDraft(ctx context.Context, params CreateDraftParams) (*entity.AgentDraft, error)
	GetDraft(ctx context.Context, agentID int64) (*entity.AgentDraft, error)
	ListDrafts(ctx context.Context, spaceID int64) ([]*entity.AgentDraft, error)
	UpdateDraft(ctx context.Context, params UpdateDraftParams) (*entity.AgentDraft, error)
	DeleteDraft(ctx context.Context, agentID, operatorID int64) error
}
