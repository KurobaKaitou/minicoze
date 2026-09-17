package llm

import (
	"context"
	"fmt"
	"strings"

	"github.com/cloudwego/eino-ext/components/model/openai"
	"github.com/cloudwego/eino/components/model"
)

type BuildParams struct {
	Protocol string
	BaseURL  string
	APIKey   string
	Model    string
}

const (
	OPENAI = "OPENAI"
	OLLAMA = "OLLAMA"
)

func BuildChatModel(ctx context.Context, params BuildParams) (model.BaseChatModel, error) {
	protocol := strings.ToUpper(strings.TrimSpace(params.Protocol))
	switch protocol {
	case OPENAI, OLLAMA:
		baseURL := strings.TrimSuffix(params.BaseURL, "/")
		if params.Protocol == OLLAMA && !strings.HasSuffix(baseURL, "/") {
			baseURL += "/v1"
		}
		return openai.NewChatModel(ctx, &openai.ChatModelConfig{
			BaseURL: baseURL,
			APIKey:  params.APIKey,
			Model:   params.Model,
		})
	default:
		return nil, fmt.Errorf(`protocol "%s" is not supported`, params.Protocol)
	}
}
