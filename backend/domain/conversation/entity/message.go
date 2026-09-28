package entity

type MessageRole string

const (
	MessageRoleUser      MessageRole = "user"
	MessageRoleAssistant MessageRole = "assistant"
	MessageRoleSystem    MessageRole = "system"
	MessageRoleTool      MessageRole = "tool"
)

type MessageStatus int16

const (
	MessageStatusAvailable MessageStatus = 1
	MessageStatusFailed    MessageStatus = 5
	MessageStatusStreaming MessageStatus = 6
	MessageStatusPending   MessageStatus = 7
)

type MessageType string

const (
	MessageTypeQuestion      MessageType = "question"
	MessageTypeFunctionCall  MessageType = "function_call"
	MessageTypeToolResponse  MessageType = "tool_response"
	MessageTypeAnswer        MessageType = "answer"
	MessageTypeKnowledge     MessageType = "knowledge"
	MessageTypeVerbose       MessageType = "verbose"
	MessageTypeInterrupt     MessageType = "interrupt"
	MessageTypeToolAsAnswer  MessageType = "tool_as_answer"
	MessageTypeToolMidAnswer MessageType = "tool_mid_answer"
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
	MessageType      MessageType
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
