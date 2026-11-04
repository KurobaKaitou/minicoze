package entity

type RunStatus string

const (
	RunStatusCreated    RunStatus = "created"
	RunStatusInProgress RunStatus = "in_progress"
	RunStatusCompleted  RunStatus = "completed"
	RunStatusFailed     RunStatus = "failed"
)

func (s RunStatus) string() string {
	return string(s)
}

type RunSource int16

const (
	RunSourceApi RunSource = 0
	RunSourceWeb RunSource = 1
)

type Usage struct {
	InputTokens     int64 `json:"input_tokens"`
	OutputTokens    int64 `json:"output_tokens"`
	CacheReadTokens int64 `json:"cache_read_tokens,omitempty"`
}

type Run struct {
	ID             int64
	ConversationID int64
	SectionID      int64
	AgentID        int64
	ModelID        int64
	UserID         int64
	Source         RunSource
	Status         RunStatus
	CreatorID      int64
	FailedAt       int64
	FirstTokenAt   int64
	CompletedAt    int64
	LastError      string
	ChatRequest    string
	Ext            string
	Usage          *Usage
	SpaceID        int64
	Cost           int64
	ModelPricing   *ModelPricing
	CreatedAt      int64
	UpdatedAt      int64
}
