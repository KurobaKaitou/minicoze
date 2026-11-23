package entity

type SpanView struct {
	ID               int64
	NodeID           string
	Name             string
	ParentSpanID     int64
	SpanType         string
	Status           string
	StartAt          int64
	EndAt            int64
	DurationMs       int64
	PromptTokens     int64
	CompletionTokens int64
	Meta             string
}
