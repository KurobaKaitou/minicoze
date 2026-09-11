package entity

type MessageRole string

const (
	MessageRoleUser      MessageRole = "user"
	MessageRoleAssistant MessageRole = "assistant"
	MessageRoleSystem    MessageRole = "system"
)

type MessageStatus int16

const (
	MessageStatusAvailable MessageStatus = 1
	MessageStatusFailed    MessageStatus = 5
	MessageStatusStreaming MessageStatus = 6
	MessageStatusPending   MessageStatus = 7
)

func (r MessageRole) string() string {
	return string(r)
}

type Message struct {
	ID               int64
	RunID            int64
	ConversationID   int64
	UserID           int64
	AgentID          int64
	Role             MessageRole
	ContentType      string
	Content          string
	MessageType      string
	DisplayContent   string
	Ext              string
	SectionID        int64
	BrokenPosition   int32
	Status           MessageStatus
	ModelContent     string
	MetaInfo         string
	ReasoningContent string
	CreatedAt        int64
	UpdatedAt        int64
}
