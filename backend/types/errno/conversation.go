package errno

import "github.com/KurobaKaitou/minicoze/backend/pkg/errorx/code"

// conversation 900 000 000 ~ 999 999 999
const (
	ErrConversationInvalidParamCode = 900000001
)

func init() {
	code.Register(ErrConversationInvalidParamCode, "invalid parameters : {msg}", code.WithAffectStability(false))
}
