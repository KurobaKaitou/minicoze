package llm

import (
	"context"
	"fmt"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
	"github.com/cloudwego/eino-ext/components/model/openai"
	"github.com/cloudwego/eino/components/model"
)

type BuildParams struct {
	Protocol            string
	BaseURL             string
	APIKey              string
	Model               string
	Temperature         *float64
	TopP                *float64
	MaxCompletionTokens *int64
}

const (
	OPENAI = "OPENAI"
	OLLAMA = "OLLAMA"
)

func BuildChatModel(ctx context.Context, params BuildParams) (model.ToolCallingChatModel, error) {
	protocol := strings.ToUpper(strings.TrimSpace(params.Protocol))
	switch protocol {
	case OPENAI, OLLAMA:
		baseURL := strings.TrimSuffix(params.BaseURL, "/")
		if params.Protocol == OLLAMA && !strings.HasSuffix(baseURL, "/") {
			baseURL += "/v1"
		}
		config := &openai.ChatModelConfig{
			BaseURL: baseURL,
			APIKey:  params.APIKey,
			Model:   params.Model,
		}
		if params.Temperature != nil {
			config.Temperature = ptr.Of(float32(*params.Temperature))
		}
		if params.TopP != nil {
			config.TopP = ptr.Of(float32(*params.TopP))
		}
		if params.MaxCompletionTokens != nil {
			config.MaxCompletionTokens = ptr.Of(int(*params.MaxCompletionTokens))
		}
		return openai.NewChatModel(ctx, config)
	default:
		return nil, fmt.Errorf(`protocol "%s" is not supported`, params.Protocol)
	}
}
