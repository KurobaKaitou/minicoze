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

type RunWorkflowParams struct {
	WorkflowID int64
	CreatorID  int64
	CommitID   int64
	InputJSON  string
}

type RunWorkflowResult struct {
	Execution   *entity.Execution
	Output      map[string]any
	NodeTotal   int32
	NodeSkipped int32
}

type RunWorkflowSyncParams struct {
	WorkflowID int64
	CreatorID  int64
	CommitID   int64
	Kind       entity.ExecutionKind
	Input      map[string]any
}

type WorkflowService interface {
	CreateWorkflow(ctx context.Context, params CreateWorkflowParams) (*entity.Meta, error)
	GetWorkflow(ctx context.Context, workflowID int64) (*entity.Meta, *entity.Draft, error)
	ListWorkflows(ctx context.Context, params ListWorkflowsParams) ([]*entity.Meta, int64, error)
	DeleteWorkflow(ctx context.Context, workflowID int64) error

	SaveDraft(ctx context.Context, params SaveDraftParams) (*entity.Snapshot, error)

	PublishWorkflow(ctx context.Context, params PublishWorkflowParams) (*entity.Version, int64, error)
	GetPublishedVersion(ctx context.Context, workflowID int64) (*entity.Meta, *entity.Version, error)
	ListVersions(ctx context.Context, workflowID int64) ([]*entity.Version, error)
	ListSnapshots(ctx context.Context, workflowID int64, limit int32) ([]*entity.Snapshot, error)

	RunWorkflow(ctx context.Context, params RunWorkflowParams) (*RunWorkflowResult, error)
	RunWorkflowSync(ctx context.Context, params RunWorkflowSyncParams) (*RunWorkflowResult, error)
	GetExecution(ctx context.Context, executionID int64) (*entity.Execution, []*entity.NodeExecution, error)

	MarkInterruptedExecutions(ctx context.Context) (int64, error)
	ListExecutionSpans(ctx context.Context, executionID int64) (int64, []*entity.SpanView, error)
	CancelExecution(ctx context.Context, executionID int64) error

	StreamExecution(ctx context.Context, executionID int64, emit func(event string, data any) error) error
	SyncAgentWorkflowRefs(ctx context.Context, agentID int64, workflowIDs []int64) error
	ClearAgentWorkflowRefs(ctx context.Context, agentID int64) error
}
