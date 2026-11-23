package entity

import "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"

type SpanView struct {
	ID               int64
	NodeID           string
	ParentSpanID     int64
	SpanType         entity.SpanType
	Status           entity.SpanStatus
	StartAt          int64
	EndAt            int64
	DurationMs       int64
	PromptTokens     int64
	CompletionTokens int64
	Meta             string
}
