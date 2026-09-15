package openai

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/ternary"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
)

const requestTimeout = 30 * time.Second

type Fetcher struct {
	client *http.Client
}

type modelsResponse struct {
	Data []struct {
		ID               string `json:"id"`
		Name             string `json:"name"`
		Object           string `json:"object"`
		Created          int64  `json:"created"`
		OwnedBy          string `json:"owned_by"`

		ContextWindow    *int64 `json:"context_window"`
		ContextLength    *int64 `json:"context_length"`    // OpenRouter
		MaxOutputLength  *int64 `json:"max_output_length"` // ZhiPu 系
		MaxInputTokens   *int64 `json:"max_input_tokens"`  // Anthropic 系
		MaxOutputTokens  *int64 `json:"max_output_tokens"`
		MaxTokens        *int64 `json:"max_tokens"`
		Limit            *struct {
			Context *int64 `json:"context"`
			Output  *int64 `json:"output"`
		} `json:"limit"` // OpenRouter 嵌套
	}
}

func New() *Fetcher {
	return &Fetcher{
		client: &http.Client{
			Timeout: requestTimeout,
		},
	}
}

func (f *Fetcher) ListModels(ctx context.Context, provider entity.Provider) ([]entity.RemoteModel, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimSuffix(provider.BaseURL, "/")+"/v1/models", nil)
	if err != nil {
		return nil, fmt.Errorf("openai list models: build request: %w", err)
	}
	req.Header.Set("Accept", "application/json")
	if provider.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+provider.APIKey)
	}
	resp, err := f.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("openai list models: do request: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("openai list models: unexpected status: %d", resp.StatusCode)
	}
	var parsed modelsResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return nil, fmt.Errorf("openai list models: decode response: %w", err)
	}
	models := make([]entity.RemoteModel, 0, len(parsed.Data))
	for _, model := range parsed.Data {
		if model.ID == "" {
			continue
		}
		ctxWin, maxOut := model.ContextWindow, model.MaxOutputTokens
		if ctxWin == nil {
			ctxWin = model.ContextLength
		}
		if maxOut == nil {
			maxOut = model.MaxOutputLength
		}
		models = append(models, entity.RemoteModel{
			Name:            model.ID,
			DisplayName:     model.Name,
			ContextWindow:   ternary.IFElse(ctxWin == nil, 0, ptr.From(ctxWin)),
			MaxOutputTokens: ternary.IFElse(maxOut == nil, 0, ptr.From(maxOut)),
		})
	}
	return models, nil
}
