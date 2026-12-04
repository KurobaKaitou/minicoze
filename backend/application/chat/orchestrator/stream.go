package orchestrator

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/strs"
	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
)

type accumulate struct {
	content      strings.Builder
	reasoning    strings.Builder
	usage        *conversationEntity.Usage
	firstTokenAt int64
	toolMessages []*conversationEntity.Message
}

func (a *accumulate) result(rounds int, hitLimit bool) *Result {
	return &Result{
		Content:       a.content.String(),
		Reasoning:     a.reasoning.String(),
		Usage:         a.usage,
		FirstTokenAt:  a.firstTokenAt,
		ToolMessages:  a.toolMessages,
		Rounds:        rounds,
		HitRoundLimit: hitLimit,
	}
}

func recordLLMSpan(tracer Tracer, start, end int64, usage *conversationEntity.Usage, status conversationEntity.SpanStatus, meta map[string]any) {
	if tracer == nil {
		return
	}
	tracer.AddLLMSpan(start, end, usage, status, meta)
}

func recordToolSpan(tracer Tracer, start, end int64, name string, status conversationEntity.SpanStatus, meta map[string]any) {
	if tracer == nil {
		return
	}
	tracer.AddToolSpan(start, end, name, status, meta)
}

func toolSpanStatus(errMsg string) conversationEntity.SpanStatus {
	if errMsg != "" {
		return conversationEntity.SpanStatusError
	}
	return conversationEntity.SpanStatusOK
}

func streamRound(ctx context.Context, chatModel model.ToolCallingChatModel, messages []*schema.Message, round int, acc *accumulate, sink Sink, tracer Tracer) (*schema.Message, *conversationEntity.Usage, error) {
	roundStart := time.Now().UnixMilli()
	roundUsage := &conversationEntity.Usage{}

	chatReader, err := chatModel.Stream(ctx, messages)
	if err != nil {
		return nil, nil, fmt.Errorf("stream chat model: %w", err)
	}

	var chunks []*schema.Message
	for {
		chunk, recvErr := chatReader.Recv()
		if errors.Is(recvErr, io.EOF) {
			break
		}
		if recvErr != nil {
			chatReader.Close()
			recordLLMSpan(tracer, roundStart, time.Now().UnixMilli(), roundUsage, conversationEntity.SpanStatusError, map[string]any{
				"round": round,
				"error": strs.Truncate(recvErr.Error(), 300),
			})
			return nil, roundUsage, fmt.Errorf("read chunk: %w", recvErr)
		}
		chunks = append(chunks, chunk)

		if acc.firstTokenAt == 0 && (chunk.ReasoningContent != "" || chunk.Content != "") {
			acc.firstTokenAt = time.Now().UnixMilli()
		}
		// write reasoning content
		if chunk.ReasoningContent != "" {
			acc.reasoning.WriteString(chunk.ReasoningContent)
			if sendErr := sink.ReasoningDelta(chunk.ReasoningContent); sendErr != nil {
				chatReader.Close()
				recordLLMSpan(tracer, roundStart, time.Now().UnixMilli(), roundUsage, conversationEntity.SpanStatusError, map[string]any{
					"round": round,
					"error": strs.Truncate(sendErr.Error(), 300),
				})
				return nil, roundUsage, fmt.Errorf("write reasoning delta: %w", sendErr)
			}
		}
		// write content
		if chunk.Content != "" {
			acc.content.WriteString(chunk.Content)
			if sendErr := sink.ContentDelta(chunk.Content); sendErr != nil {
				chatReader.Close()
				recordLLMSpan(tracer, roundStart, time.Now().UnixMilli(), roundUsage, conversationEntity.SpanStatusError, map[string]any{
					"round": round,
					"error": strs.Truncate(sendErr.Error(), 300),
				})
				return nil, roundUsage, fmt.Errorf("write content delta: %w", sendErr)
			}
		}
		// meta
		if chunk.ResponseMeta != nil && chunk.ResponseMeta.Usage != nil {
			usage := chunk.ResponseMeta.Usage
			if acc.usage == nil {
				acc.usage = &conversationEntity.Usage{}
			}
			// accumulate
			acc.usage.InputTokens += int64(usage.PromptTokens)
			acc.usage.OutputTokens += int64(usage.CompletionTokens)
			acc.usage.CacheReadTokens += int64(usage.PromptTokenDetails.CachedTokens)

			// round
			roundUsage.InputTokens += int64(usage.PromptTokens)
			roundUsage.OutputTokens += int64(usage.CompletionTokens)
			roundUsage.CacheReadTokens += int64(usage.PromptTokenDetails.CachedTokens)
		}
	}
	chatReader.Close()

	recordLLMSpan(tracer, roundStart, time.Now().UnixMilli(), roundUsage, conversationEntity.SpanStatusOK, map[string]any{
		"round":             round,
		"cache_read_tokens": roundUsage.CacheReadTokens,
	})
	// concat messages
	full, concatErr := schema.ConcatMessages(chunks)
	if concatErr != nil {
		return nil, roundUsage, fmt.Errorf("concat stream chunks: %w", concatErr)
	}
	return full, roundUsage, nil
}
