package errno

import "github.com/KurobaKaitou/minicoze/backend/pkg/errorx/code"

const (
	ErrOrchestratorModeNotImplemented = 200000001
	ErrOrchestratorRegistryEmpty      = 200000002
)

func init() {
	code.Register(
		ErrOrchestratorModeNotImplemented,
		"The orchestrator mode is not implemented: {mode}",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrOrchestratorRegistryEmpty,
		"The orchestrator registry is empty",
		code.WithAffectStability(false),
	)
}
