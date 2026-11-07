package errno

import "github.com/KurobaKaitou/minicoze/backend/pkg/errorx/code"

const (
	ErrEvalInvalidParamCode    = 100000001
	ErrEvalDatasetNotFoundCode = 100000002
	ErrEvalCaseNotFoundCode    = 100000003
	ErrEvalRunNotFoundCode     = 100000004
)

func init() {
	code.Register(
		ErrEvalDatasetNotFoundCode,
		"The eval dataset was not found",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrEvalRunNotFoundCode,
		"The eval run was not found",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrEvalCaseNotFoundCode,
		"The eval case was not found",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrEvalInvalidParamCode,
		"invalid parameter : {msg}",
		code.WithAffectStability(false),
	)
}
