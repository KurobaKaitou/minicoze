package chat

import (
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/application/chat/orchestrator"
)

type sseSink struct {
	send  SendFunc
	runID int64
}

func (s sseSink) ReasoningDelta(delta string) error {
	return s.send(EventReasoningDelta, map[string]any{
		"id":      fmt.Sprintf("%d", s.runID),
		"content": delta,
	})
}

func (s sseSink) ContentDelta(delta string) error {
	return s.send(EventMessageDelta, map[string]any{
		"id":      fmt.Sprintf("%d", s.runID),
		"content": delta,
	})
}

func (s sseSink) ToolCall(event orchestrator.ToolCallEvent) error {
	payload := map[string]any{
		"tool_call_id": event.CallID,
		"call_name":    event.CallName,
		"arguments":    event.Arguments,
	}
	if event.Known {
		payload["tool_name"] = event.ToolName
		payload["plugin_name"] = event.PluginName
	}
	return s.send(EventToolCall, payload)
}

func (s sseSink) ToolResult(event orchestrator.ToolResultEvent) error {
	payload := map[string]any{
		"tool_call_id": event.CallID,
		"call_name":    event.CallName,
		"result":       event.Result,
	}
	if event.Known {
		payload["tool_name"] = event.ToolName
		payload["plugin_name"] = event.PluginName
		payload["status"] = event.Status
		payload["cost_ms"] = event.CostMS
	}
	if event.RefID != "" {
		payload["ref_id"] = event.RefID
	}
	if event.ErrMsg != "" {
		payload["error"] = event.ErrMsg
	}
	return s.send(EventToolResult, payload)
}
