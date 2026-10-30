package errno

import "github.com/KurobaKaitou/minicoze/backend/pkg/errorx/code"

// prompt 300 000 000 ~ 399 999 999
const (
	ErrPromptNotFoundCode      = 300000001
	ErrPromptInvalidParamCode  = 300000002
	ErrPromptPermissionCode    = 300000003
	ErrPromptDuplicateNameCode = 300000004
)

func init() {
	code.Register(
		ErrPromptNotFoundCode,
		"Prompt was not found",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrPromptInvalidParamCode,
		"invalid parameter : {msg}",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrPromptPermissionCode,
		"unauthorized access : {msg}",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrPromptDuplicateNameCode,
		"Prompt name already exist : {name}",
		code.WithAffectStability(false),
	)
}
