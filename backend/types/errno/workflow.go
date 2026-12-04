package errno

import "github.com/KurobaKaitou/minicoze/backend/pkg/errorx/code"

const (
	ErrWorkflowNotFoundCode          = 1100000001
	ErrWorkflowCommitConflictCode    = 1100000002
	ErrWorkflowInvalidCanvasCode     = 1100000003
	ErrWorkflowReferencedCode        = 1100000004
	ErrWorkflowEmptyCanvasCode       = 1100000005
	ErrWorkflowVersionDuplicateCode  = 1100000006
	ErrWorkflowVersionNotFoundCode   = 1100000007
	ErrWorkflowInvalidParamsCode     = 1100000008
	ErrWorkflowSnapshotNotFoundCode  = 1100000009
	ErrWorkflowCanvasCycleCode       = 1100000010
	ErrWorkflowExecutionNotFoundCode = 1100000011
	ErrWorkflowNodeUnknownCode       = 1100000012
	ErrWorkflowNodeConfigCode        = 1100000013
	ErrWorkflowNodeRuntimeCode       = 1100000014
)

func init() {
	code.Register(ErrWorkflowNotFoundCode, "The workflow is not found", code.WithAffectStability(false))
	code.Register(ErrWorkflowCommitConflictCode, "The workflow draft has been modified by another session", code.WithAffectStability(false))
	code.Register(ErrWorkflowInvalidCanvasCode, "Invalid workflow canvas: {msg}", code.WithAffectStability(false))
	code.Register(ErrWorkflowReferencedCode, "The workflow is referenced by {count} resource(s) (workflow or agent)", code.WithAffectStability(false))
	code.Register(ErrWorkflowEmptyCanvasCode, "The workflow has no saved canvas yet", code.WithAffectStability(false))
	code.Register(ErrWorkflowVersionDuplicateCode, "The workflow version {version} already exists", code.WithAffectStability(false))
	code.Register(ErrWorkflowVersionNotFoundCode, "The workflow version is not found", code.WithAffectStability(false))
	code.Register(ErrWorkflowInvalidParamsCode, "invalid parameter : {msg}", code.WithAffectStability(false))
	code.Register(ErrWorkflowSnapshotNotFoundCode, "The workflow snapshot is not found", code.WithAffectStability(false))
	code.Register(ErrWorkflowCanvasCycleCode, "The workflow canvas has a cycle", code.WithAffectStability(false))
	code.Register(ErrWorkflowExecutionNotFoundCode, "The workflow execution is not found", code.WithAffectStability(false))
	code.Register(ErrWorkflowNodeUnknownCode, "Unknown workflow node type {type} at node {node}", code.WithAffectStability(false))
	code.Register(ErrWorkflowNodeConfigCode, "Invalid workflow node config at node {node}: {msg}", code.WithAffectStability(false))
	code.Register(ErrWorkflowNodeRuntimeCode, "Workflow node {node} failed: {msg}", code.WithAffectStability(false))
}
