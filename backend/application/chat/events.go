package chat

const (
	EventChatCreated        = "conversation.chat.created"
	EventReasoningDelta     = "conversation.message.reasoning_delta"
	EventReasoningCompleted = "conversation.message.reasoning_completed"
	EventMessageDelta       = "conversation.message.delta"
	EventMessageCompleted   = "conversation.message.completed"
	EventChatCompleted      = "conversation.chat.completed"
	EventChatFailed         = "conversation.chat.failed"
	EventStreamDone         = "conversation.stream.done"
	EventToolCall           = "conversation.tool.call"
	EventToolResult         = "conversation.tool.result"
	EventKnowledgeRecall    = "conversation.knowledge.recall"
)
