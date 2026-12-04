package chat

import (
	"encoding/json"

	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/cloudwego/eino/schema"
)

func toSchemaMessage(systemPrompt string, history []*conversationEntity.Message, content string) []*schema.Message {
	messages := make([]*schema.Message, 0, len(history)+2)
	messages = append(messages, &schema.Message{Role: schema.System, Content: systemPrompt})

	for _, message := range pairs(history) {
		if message.ModelContent != "" {
			var restored schema.Message
			if err := json.Unmarshal([]byte(message.ModelContent), &restored); err == nil {
				restored.ReasoningContent = ""
				messages = append(messages, &restored)
				continue
			}
		}
		if message.Content == "" {
			continue
		}
		messages = append(messages, &schema.Message{
			Role:    schema.RoleType(message.Role),
			Content: message.Content,
		})
	}

	messages = append(messages, &schema.Message{Role: schema.User, Content: content})
	return messages
}

func serialize2ModelContent(roleType schema.RoleType, content string) (string, error) {
	messageRaw := &schema.Message{Role: roleType, Content: content}
	serializedModelContent, err := json.Marshal(messageRaw)
	return string(serializedModelContent), err
}

// pairs 过滤出「可安全喂给模型」的历史：function_call 与 tool_response 必须成对。
func pairs(history []*conversationEntity.Message) []*conversationEntity.Message {
	need := make(map[string]struct{}, len(history))
	have := make(map[string]struct{}, len(history))
	for _, m := range history {
		switch m.MessageType {
		case conversationEntity.MessageTypeFunctionCall:
			for _, id := range callIDsOf(m) {
				need[id] = struct{}{}
			}
		case conversationEntity.MessageTypeToolResponse:
			if id := callIDOf(m); id != "" {
				have[id] = struct{}{}
			}
		}
	}

	out := make([]*conversationEntity.Message, 0, len(history))
	for _, m := range history {
		switch m.MessageType {
		case conversationEntity.MessageTypeFunctionCall:
			ids := callIDsOf(m)
			if len(ids) == 0 {
				continue // 连自己声明了啥都读不出来，不敢用
			}
			complete := true
			for _, id := range ids {
				if _, hit := have[id]; !hit {
					complete = false
					break
				}
			}
			if !complete {
				continue // 有 call 没回 → 整条丢弃
			}
			out = append(out, m)
		case conversationEntity.MessageTypeToolResponse:
			if _, hit := need[callIDOf(m)]; !hit {
				continue // 没有对应的 function_call → 丢弃
			}
			out = append(out, m)
		default:
			out = append(out, m)
		}
	}
	return out
}

func callIDsOf(m *conversationEntity.Message) []string {
	var ext struct {
		CallIDs []string `json:"call_ids"`
	}
	_ = json.Unmarshal([]byte(m.Ext), &ext)
	return ext.CallIDs
}

func callIDOf(m *conversationEntity.Message) string {
	var ext struct {
		CallID string `json:"call_id"`
	}
	_ = json.Unmarshal([]byte(m.Ext), &ext)
	return ext.CallID
}
