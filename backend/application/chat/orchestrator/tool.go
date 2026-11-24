package orchestrator

import (
	"context"
	"fmt"
	"time"

	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/infra/toolcall"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/strs"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/ternary"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/cloudwego/eino/schema"
	"github.com/cloudwego/hertz/pkg/common/json"
)

type toolRunner struct {
	runID     int64
	nameMaps  map[string]*toolcall.Binding
	callNames string
	sink      Sink
	tracer    Tracer
}

func newToolRunner(bindings []*toolcall.Binding, runID int64, sink Sink, tracer Tracer) *toolRunner {
	return &toolRunner{
		runID:     runID,
		nameMaps:  toolcall.IndexByName(bindings),
		callNames: toolcall.Names(bindings),
		sink:      sink,
		tracer:    tracer,
	}
}

type invokeOutcome struct {
	text       string
	callName   string
	toolName   string
	pluginName string
	status     int
	costMS     int64
	errMsg     string
	refID      string
}

func (r *toolRunner) run(ctx context.Context, full *schema.Message, round int) (next []*schema.Message, persisted []*conversationEntity.Message, err error) {
	functionCallModelContent, err := json.Marshal(full)
	if err != nil {
		return nil, nil, fmt.Errorf("marshal function_call model_content: %w", err)
	}
	callIDs := slices.Transform(full.ToolCalls, func(toolCall schema.ToolCall) string {
		return toolCall.ID
	})

	functionCallView, _ := json.Marshal(full.ToolCalls)
	functionCallExt, _ := json.Marshal(map[string]any{
		"call_ids": callIDs,
		"round":    round,
	})
	persisted = append(persisted, &conversationEntity.Message{
		RunID:        r.runID,
		Role:         conversationEntity.MessageRoleAssistant,
		MessageType:  conversationEntity.MessageTypeFunctionCall,
		Content:      string(functionCallView),
		ModelContent: string(functionCallModelContent),
		Ext:          string(functionCallExt),
	})

	next = make([]*schema.Message, 0, len(full.ToolCalls))
	for _, toolCall := range full.ToolCalls {
		toolStart := time.Now().UnixMilli()
		invokeResult := r.invoke(ctx, toolCall)
		meta := map[string]any{
			"call_id":    toolCall.ID,
			"tool_name":  invokeResult.toolName,
			"plugin":     invokeResult.pluginName,
			"cost_ms":    invokeResult.costMS,
			"status":     invokeResult.status,
			"arguments":  strs.Truncate(toolCall.Function.Arguments, 200),
			"output_len": len(invokeResult.text),
		}
		if invokeResult.refID != "" {
			meta["execution_id"] = invokeResult.refID
		}
		recordToolSpan(r.tracer, toolStart, time.Now().UnixMilli(), toolCall.Function.Name, toolSpanStatus(invokeResult.errMsg), meta)
		toolMsg := &schema.Message{
			Role:       schema.Tool,
			ToolCallID: toolCall.ID,
			Content:    invokeResult.text,
		}
		next = append(next, toolMsg)

		toolCallResponseModelContent, marshalErr := json.Marshal(toolMsg)
		if marshalErr != nil {
			return nil, nil, fmt.Errorf("marshal tool_response model_content: %w", marshalErr)
		}
		toolCallResponseExt, _ := json.Marshal(map[string]any{
			"call_id":       toolCall.ID,
			"tool_name":     invokeResult.toolName,
			"plugin":        invokeResult.pluginName,
			"status":        invokeResult.status,
			"cost_ms":       invokeResult.costMS,
			"plugin_status": ternary.IFElse(invokeResult.errMsg != "", "fail", "success"),
			"execution_id":  invokeResult.refID,
		})

		persisted = append(persisted, &conversationEntity.Message{
			RunID:        r.runID,
			Role:         conversationEntity.MessageRoleAssistant,
			MessageType:  conversationEntity.MessageTypeToolResponse,
			Content:      invokeResult.text,
			ModelContent: string(toolCallResponseModelContent),
			Ext:          string(toolCallResponseExt),
		})
	}
	return next, persisted, nil
}

func (r *toolRunner) invoke(ctx context.Context, toolCall schema.ToolCall) invokeOutcome {
	callName := toolCall.Function.Name
	out := invokeOutcome{text: callName, callName: callName}

	binding, ok := r.nameMaps[callName]
	if sendErr := r.sink.ToolCall(ToolCallEvent{
		CallID:     toolCall.ID,
		CallName:   callName,
		Arguments:  toolCall.Function.Arguments,
		ToolName:   bindingToolName(binding),
		PluginName: bindingPluginName(binding),
		Known:      ok,
	}); sendErr != nil {
		logs.CtxWarnf(ctx, "[tool] send tool.call failed: %v", sendErr)
	}

	if !ok {
		out.text = fmt.Sprintf("tool %q not exist. current available tool: %s", callName, r.callNames)
		if sendErr := r.sink.ToolResult(ToolResultEvent{
			CallID:   toolCall.ID,
			CallName: callName,
			Result:   out.text,
		}); sendErr != nil {
			logs.CtxWarnf(ctx, "[tool] send tool.call result failed: %v", sendErr)
		}
		return out
	}

	out.toolName = bindingToolName(binding)
	out.pluginName = bindingPluginName(binding)

	result := binding.Invoke(ctx, toolCall.Function.Arguments)
	out.text = result.Text
	out.status = result.Status
	out.costMS = result.CostMS
	out.errMsg = result.ErrMsg
	out.refID = result.RefID

	if sendErr := r.sink.ToolResult(ToolResultEvent{
		CallID:     toolCall.ID,
		CallName:   callName,
		Result:     out.text,
		ErrMsg:     out.errMsg,
		ToolName:   out.toolName,
		PluginName: out.pluginName,
		Status:     out.status,
		CostMS:     out.costMS,
		Known:      true,
		RefID:      out.refID,
	}); sendErr != nil {
		logs.CtxWarnf(ctx, "[tool] send tool.call result failed: %v", sendErr)
	}
	return out
}

func bindingToolName(b *toolcall.Binding) string {
	if b == nil {
		return ""
	}
	if b.ToolDO != nil {
		return b.ToolDO.Name
	}
	if b.ToolInfo != nil {
		return b.ToolInfo.Name
	}
	return b.CallName
}

func bindingPluginName(b *toolcall.Binding) string {
	if b == nil {
		return ""
	}
	if b.PluginName != "" {
		return b.PluginName
	}
	if b.ToolInfo != nil {
		if kind, ok := b.ToolInfo.Extra["kind"].(string); ok && kind == "workflow" {
			return "workflow"
		}
	}
	return ""
}
