package errno

import "github.com/KurobaKaitou/minicoze/backend/pkg/errorx/code"

// model manage 800 000 000 ~ 899 999 999
const (
	ErrModelNotFoundCode     = 800000001
	ErrModelsNotProvidedCode = 800000002

	ErrProviderNotFoundCode = 800000003
)

func init() {
	code.Register(
		ErrModelNotFoundCode,
		"The model was not found",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrModelsNotProvidedCode,
		"The models were not provided",
		code.WithAffectStability(false),
	)
}
