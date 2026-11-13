package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
)

type CreateWorkflowParams struct {
	SpaceID     int64
	CreatorID   int64
	Name        string
	Description string
	IconURI     string
}

type ListWorkflowsParams struct {
	SpaceID int64
	Keyword string
	Page    int
	Size    int
}

type SaveDraftParams struct {
	WorkflowID   int64
	CreatorID    int64
	SchemaJSON   string
	Message      string
	BaseCommitID int64
}

type PublishWorkflowParams struct {
	WorkflowID  int64
	CreatorID   int64
	CommitID    int64
	Description string
}

type WorkflowService interface {
	CreateWorkflow(ctx context.Context, params CreateWorkflowParams) (*entity.Meta, error)
	GetWorkflow(ctx context.Context, workflowID int64) (*entity.Meta, *entity.Draft, error)
	ListWorkflows(ctx context.Context, params ListWorkflowsParams) ([]*entity.Meta, int64, error)
	DeleteWorkflow(ctx context.Context, workflowID int64) error

	SaveDraft(ctx context.Context, params SaveDraftParams) (*entity.Snapshot, error)

	PublishWorkflow(ctx context.Context, params PublishWorkflowParams) (*entity.Version, int64, error)
	ListVersions(ctx context.Context, workflowID int64) ([]*entity.Version, error)
	ListSnapshots(ctx context.Context, workflowID int64, limit int32) ([]*entity.Snapshot, error)
}
