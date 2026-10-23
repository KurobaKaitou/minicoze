package errno

import "github.com/KurobaKaitou/minicoze/backend/pkg/errorx/code"

// single Knowledge(bot) 400 000 000 ~ 499 999 999
const (
	ErrKnowledgeNotFoundCode         = 400000001
	ErrKnowledgeInvalidParamCode     = 400000002
	ErrKnowledgeDocumentNotFoundCode = 400000003
	ErrKnowledgeMQSendFailCode       = 400000005
	ErrKnowledgeSliceNotFoundCode    = 400000006
)

func init() {
	code.Register(
		ErrKnowledgeNotFoundCode,
		"The Knowledge was not found",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrKnowledgeInvalidParamCode,
		"invalid parameter : {msg}",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrKnowledgeDocumentNotFoundCode,
		"The Knowledge document was not found",
		code.WithAffectStability(false),
	)
	code.Register(
		ErrKnowledgeMQSendFailCode,
		"The Knowledge MQ send fail : {msg}",
		code.WithAffectStability(false),
	)
	code.Register(ErrKnowledgeMQSendFailCode,
		"The Knowledge MQ send fail : {msg}",
		code.WithAffectStability(false),
	)
}
