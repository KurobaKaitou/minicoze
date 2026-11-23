package entity

type SpanType string

const (
	SpanTypeLLM      SpanType = "llm"
	SpanTypeTool     SpanType = "tool"
	SpanTypeRun      SpanType = "run"
	SpanTypeRetrieve SpanType = "retrieve"
	SpanTypeNode     SpanType = "node"
)

type SpanStatus string

const (
	SpanStatusOK       SpanStatus = "ok"
	SpanStatusError    SpanStatus = "error"
	SpanStatusDegraded SpanStatus = "degraded"
)

type Span struct {
	ID               int64
	RunID            int64
	SpaceID          int64
	ParentSpanID     int64
	ExecutionID      int64
	SpanType         SpanType
	Name             string
	Status           SpanStatus
	StartAt          int64
	EndAt            int64
	DurationMs       int64
	PromptTokens     int64
	CompletionTokens int64
	Meta             string
	CreatedAt        int64
}

type CostSummaryParams struct {
	SpaceID int64
	FromMs  int64
	ToMs    int64
	GroupBy string
}

type CostBucket struct {
	Key             string
	Label           string
	Runs            int64
	InputTokens     int64
	OutputTokens    int64
	CacheReadTokens int64
	Cost            int64
}
