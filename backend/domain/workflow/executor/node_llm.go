package executor

import (
	"context"
	"errors"
	"io"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/strs"
	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
)

func llmNodeExecute(node *Node, deps Deps, graph *Graph) (nodeExecute, error) {
	config, err := parseLLMConfig(node)
	if err != nil {
		return nil, err
	}
	if deps.ChatModel == nil {
		return nil, configError(node.ID, "llm node is not enabled: chat model factory is not injected")
	}
	return func(ctx context.Context, state map[string]any) (map[string]any, nodeMeta, error) {
		systemPrompt, warnings := ResolveTemplate(graph, node.ID, config.SystemPrompt, state)
		prompt, promptWarnings := ResolveTemplate(graph, node.ID, config.Prompt, state)
		warnings = append(warnings, promptWarnings...)

		input := map[string]any{
			"model_id": config.ModelID,
			"prompt":   strs.Truncate(prompt, maxDebugText),
		}
		if strings.TrimSpace(config.SystemPrompt) != "" {
			input["system_prompt"] = strs.Truncate(systemPrompt, maxDebugText)
		}
		chatModel, err := deps.ChatModel.Build(ctx, config.ModelID, ModelOptions{
			Temperature: config.Temperature,
			TopP:        config.TopP,
			MaxTokens:   config.MaxTokens,
		})
		if err != nil {
			return state, nodeMeta{Input: input}, runtimeError(node.ID, "build chat model", err)
		}
		messages := make([]*schema.Message, 0, 2)
		if strings.TrimSpace(systemPrompt) != "" {
			messages = append(messages, schema.SystemMessage(systemPrompt))
		}
		messages = append(messages, schema.UserMessage(prompt))

		startAt := time.Now().UnixMilli()
		answer, usage, genErr := chatModelGenerate(ctx, chatModel.Model, messages)
		endAt := time.Now().UnixMilli()
		segment := Segment{
			SpanType: entity.SpanTypeLLM,
			Name:     chatModel.Name,
			StartAt:  startAt,
			EndAt:    endAt,
			Status:   entity.SpanStatusOK,
			Meta:     map[string]any{"model_id": config.ModelID},
		}
		if genErr != nil {
			segment.Status = entity.SpanStatusError
			segment.Meta["error"] = genErr.Error()
			return state, nodeMeta{
				Input:    input,
				Segments: []Segment{segment},
			}, runtimeError(node.ID, "chat model generate", genErr)
		}
		out := map[string]any{
			"answer": answer,
			"model":  chatModel.Name,
			"usage": map[string]any{
				"prompt_tokens":     0,
				"completion_tokens": 0,
				"cache_read":        0,
				"total_tokens":      0,
			},
			"cost_micro_usd": int64(0),
		}
		if usage != nil {
			out["usage"] = map[string]any{
				"prompt_tokens":     usage.PromptTokens,
				"completion_tokens": usage.CompletionTokens,
				"cache_read":        usage.PromptTokenDetails.CachedTokens,
				"total_tokens":      usage.TotalTokens,
			}
			out["cost_micro_usd"] = chatModel.Pricing.CostMicroUSD(
				int64(usage.PromptTokens), int64(usage.CompletionTokens), int64(usage.PromptTokenDetails.CachedTokens))

			segment.PromptTokens = int64(usage.PromptTokens)
			segment.CompletionTokens = int64(usage.CompletionTokens)
		}
		mergeWarnings(out, warnings)
		setNodeOutput(state, node.ID, out)
		return state, nodeMeta{Input: input, Segments: []Segment{segment}}, nil
	}, nil
}

func chatModelGenerate(ctx context.Context, chatModel model.BaseChatModel, messages []*schema.Message) (string, *schema.TokenUsage, error) {
	emit := DeltaEmitterFrom(ctx)
	if emit == nil {
		resp, err := chatModel.Generate(ctx, messages)
		if err != nil {
			return "", nil, err
		}
		if resp == nil {
			return "", nil, nil
		}
		return resp.Content, messageUsage(resp), nil
	}

	stream, err := chatModel.Stream(ctx, messages)
	if err != nil || stream == nil {
		resp, genErr := chatModel.Generate(ctx, messages)
		if genErr != nil {
			return "", nil, genErr
		}
		if resp == nil {
			return "", nil, err
		}
		if resp.Content != "" {
			emit(resp.Content)
		}
		return resp.Content, messageUsage(resp), nil
	}
	defer stream.Close()

	var sb strings.Builder
	var usage *schema.TokenUsage
	for {
		chunk, recvErr := stream.Recv()
		if errors.Is(recvErr, io.EOF) {
			break
		}
		if recvErr != nil {
			return sb.String(), usage, recvErr
		}
		if chunk == nil {
			continue
		}
		if chunk.Content != "" {
			sb.WriteString(chunk.Content)
			emit(chunk.Content)
		}
		if u := messageUsage(chunk); u != nil {
			usage = u
		}
	}
	return sb.String(), usage, nil
}

func messageUsage(msg *schema.Message) *schema.TokenUsage {
	if msg == nil || msg.ResponseMeta == nil {
		return nil
	}
	return msg.ResponseMeta.Usage
}
