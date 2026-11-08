package eval

import (
	"context"
	"fmt"

	evalService "github.com/KurobaKaitou/minicoze/backend/domain/eval/service"
	modelmgrService "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/llm"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
	"github.com/cloudwego/eino/schema"
)

type judgeClient struct {
	ModelSVC modelmgrService.ModelService
}

func newJudgeClient(modelSVC modelmgrService.ModelService) evalService.JudgeClient {
	return &judgeClient{
		ModelSVC: modelSVC,
	}
}

func (j *judgeClient) Complete(ctx context.Context, modelID int64, system, user string) (string, error) {
	modelDO, err := j.ModelSVC.GetModel(ctx, modelID)
	if err != nil {
		return "", fmt.Errorf("load judge model %d: %w", modelID, err)
	}
	providerDO, err := j.ModelSVC.GetProvider(ctx, modelDO.ProviderID)
	if err != nil {
		return "", fmt.Errorf("load judge provider %d: %w", modelDO.ProviderID, err)
	}
	chatModel, err := llm.BuildChatModel(ctx, llm.BuildParams{
		Protocol:            providerDO.Protocol,
		BaseURL:             providerDO.BaseURL,
		APIKey:              providerDO.APIKey,
		Model:               modelDO.Name,
		Temperature:         ptr.Of(0.0),
		MaxCompletionTokens: ptr.Of(int64(512)),
	})
	if err != nil {
		return "", fmt.Errorf("build judge chat model: %w", err)
	}
	message, err := chatModel.Generate(ctx, []*schema.Message{
		{Role: schema.System, Content: system},
		{Role: schema.User, Content: user},
	})
	if err != nil {
		return "", fmt.Errorf("judge generate: %w", err)
	}
	return message.Content, nil
}
