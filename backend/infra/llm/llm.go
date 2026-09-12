package llm

import (
	"context"
	"fmt"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	"github.com/cloudwego/eino-ext/components/model/openai"
	"github.com/cloudwego/eino/components/model"
)

type BuildParams struct {
	Protocol string
	BaseURL  string
	APIKey   string
	Model    string
}

func BuildChatModel(ctx context.Context, params BuildParams) (model.BaseChatModel, error) {
	protocol := entity.Protocol(params.Protocol)
	switch protocol {
	case entity.ProtocolOpenAI, entity.ProtocolOllama:
		baseURL := strings.TrimSuffix(params.BaseURL, "/")
		if protocol == entity.ProtocolOllama {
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
