package errno

import "github.com/KurobaKaitou/minicoze/backend/pkg/errorx/code"

// single agent(bot) 600 000 000 ~ 699 999 999
// 号段现状:user 700M / modelmgr 800M / conversation 900M(注释声明占用 900~999M)
const (
	ErrAgentNotFoundCode      = 600000001
	ErrAgentInvalidParamCode  = 600000002
	ErrAgentPermissionCode    = 600000003
	ErrAgentDuplicateNameCode = 600000004
)

func init() {
	code.Register(
		ErrAgentNotFoundCode,
		"The agent was not found",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrAgentInvalidParamCode,
		"invalid parameter : {msg}",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrAgentPermissionCode,
		"unauthorized access : {msg}",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrAgentDuplicateNameCode,
		"agent name already exist : {name}",
		code.WithAffectStability(false),
	)
}
