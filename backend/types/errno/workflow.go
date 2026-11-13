package errno

import "github.com/KurobaKaitou/minicoze/backend/pkg/errorx/code"

const (
	ErrWorkflowNotFound         = 1100000001
	ErrWorkflowCommitConflict   = 1100000002
	ErrWorkflowInvalidCanvas    = 1100000003
	ErrWorkflowReferenced       = 1100000004
	ErrWorkflowEmptyCanvas      = 1100000005
	ErrWorkflowVersionDuplicate = 1100000006
)

func init() {
	code.Register(ErrWorkflowNotFound, "The workflow is not found", code.WithAffectStability(false))
	code.Register(ErrWorkflowCommitConflict, "The workflow draft has been modified by another session", code.WithAffectStability(false))
	code.Register(ErrWorkflowInvalidCanvas, "Invalid workflow canvas JSON", code.WithAffectStability(false))
	code.Register(ErrWorkflowReferenced, "The workflow is referenced by {count} other workflows", code.WithAffectStability(false))
	code.Register(ErrWorkflowEmptyCanvas, "The workflow has no saved canvas yet", code.WithAffectStability(false))
	code.Register(ErrWorkflowVersionDuplicate, "The workflow version {version} already exists", code.WithAffectStability(false))
}
