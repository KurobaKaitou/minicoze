package errno

import "github.com/KurobaKaitou/minicoze/backend/pkg/errorx/code"

// plugin 500 000 000 ~ 599 999 999
const (
	ErrPluginNotFoundCode      = 500000001
	ErrPluginInvalidParamCode  = 500000002
	ErrPluginPermissionCode    = 500000003
	ErrPluginDuplicateNameCode = 500000004
	ErrPluginToolAmbiguousCode = 500000005
)

func init() {
	code.Register(
		ErrPluginNotFoundCode,
		"The Plugin was not found",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrPluginInvalidParamCode,
		"invalid parameter : {msg}",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrPluginPermissionCode,
		"unauthorized access : {msg}",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrPluginDuplicateNameCode,
		"Plugin name already exist : {name}",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrPluginToolAmbiguousCode,
		"Plugin has multiple tools, specify tool_id or tool_name",
		code.WithAffectStability(false),
	)
}
