package workflow

import (
	"context"
	"fmt"
	"strings"

	knowledgeService "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/service"
	modelmgrEntity "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	modelmgrService "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	pluginEntity "github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
	pluginService "github.com/KurobaKaitou/minicoze/backend/domain/plugin/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
	"github.com/KurobaKaitou/minicoze/backend/infra/llm"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
	"github.com/KurobaKaitou/minicoze/backend/infra/toolcall"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
)

type modelRuntime struct {
	ModelSVC modelmgrService.ModelService
}

var _ executor.ChatModelFactory = (*modelRuntime)(nil)

func (m *modelRuntime) Build(ctx context.Context, modelID int64, options executor.ModelOptions) (*executor.ChatModel, error) {
	modelDO, err := m.ModelSVC.GetModel(ctx, modelID)
	if err != nil {
		return nil, fmt.Errorf("get model %v: %w", modelID, err)
	}
	if modelDO.Status != modelmgrEntity.ModelStatusEnabled {
		return nil, fmt.Errorf("model %q is not enabled", modelDO.DisplayName)
	}
	providerDO, err := m.ModelSVC.GetProvider(ctx, modelDO.ProviderID)
	if err != nil {
		return nil, fmt.Errorf("get provider %v: %w", modelDO.ProviderID, err)
	}
	if providerDO.Status != modelmgrEntity.ProviderStatusEnabled {
		return nil, fmt.Errorf("provider %v is not enabled", modelDO.ProviderID)
	}
	chatModel, err := llm.BuildChatModel(ctx, llm.BuildParams{
		Protocol:            providerDO.Protocol,
		BaseURL:             providerDO.BaseURL,
		APIKey:              providerDO.APIKey,
		Model:               modelDO.Name,
		Temperature:         options.Temperature,
		TopP:                options.TopP,
		MaxCompletionTokens: options.MaxTokens,
	})
	if err != nil {
		return nil, fmt.Errorf("build chat model: %w", err)
	}
	name := modelDO.DisplayName
	if name == "" {
		name = modelDO.Name
	}
	return &executor.ChatModel{
		Model: chatModel,
		Name:  name,
		Pricing: executor.Pricing{
			Input:     modelDO.Pricing.Input,
			Output:    modelDO.Pricing.Output,
			CacheRead: modelDO.Pricing.CacheRead,
		},
	}, nil
}

var _ executor.Retriever = (*knowledgeRuntime)(nil)

type knowledgeRuntime struct {
	KnowledgeSVC knowledgeService.KnowledgeService
}

func (k *knowledgeRuntime) Retrieve(ctx context.Context, params executor.RetrieveParams) (*executor.RetrieveResult, error) {
	result, err := k.KnowledgeSVC.RetrieveForChat(ctx, knowledgeService.ChatRetrieveParams{
		KnowledgeIDs: params.KnowledgeIDs,
		Query:        params.Query,
		TopK:         params.TopK,
		MinRerank:    params.MinRerank,
	})
	if err != nil {
		return nil, err
	}
	chunks := slices.Transform(result.Citations, func(citation *knowledgeService.Citation) executor.RetrievedChunk {
		return executor.RetrievedChunk{
			Index:        citation.Index,
			SliceID:      citation.SliceID,
			DocumentID:   citation.DocumentID,
			KnowledgeID:  citation.KnowledgeID,
			DocumentName: citation.DocumentName,
			Score:        citation.Score,
			Content:      citation.Content,
		}
	})
	return &executor.RetrieveResult{Chunks: chunks}, nil
}

type pluginRuntime struct {
	PluginSVC pluginService.PluginService
	Exec      oparser.Executor
}

var _ executor.ToolInvoker = (*pluginRuntime)(nil)

func (p *pluginRuntime) Invoke(ctx context.Context, pluginID, toolID int64, toolName, argsJSON string) (*executor.ToolResult, error) {
	pluginDO, err := p.PluginSVC.GetPlugin(ctx, pluginID)
	if err != nil {
		return nil, fmt.Errorf("get plugin %v: %w", pluginID, err)
	}
	toolDO, err := pickTool(pluginDO, toolID, toolName)
	if err != nil {
		return nil, err
	}
	for _, binding := range toolcall.BuildBindings(pluginDO, p.Exec) {
		if binding == nil || binding.ToolDO == nil || binding.ToolDO.ID != toolDO.ID {
			continue
		}
		result := binding.Invoke(ctx, argsJSON)
		if result == nil {
			return nil, fmt.Errorf("tool %s returned no result", toolDO.Name)
		}
		if result.ErrMsg != "" {
			return nil, fmt.Errorf("tool %s returned an error: %v", toolDO.Name, result.ErrMsg)
		}
		return &executor.ToolResult{
			Text:   result.Text,
			Status: result.Status,
			CostMS: result.CostMS,
		}, nil
	}
	return nil, fmt.Errorf("tool %s is not executable", toolDO.Name)
}

func pickTool(pluginDO *pluginEntity.Plugin, toolID int64, toolName string) (*pluginEntity.Tool, error) {
	if pluginDO == nil {
		return nil, fmt.Errorf("plugin is nil")
	}
	tools := make([]*pluginEntity.Tool, 0, len(pluginDO.Tool))
	for _, tool := range pluginDO.Tool {
		if tool != nil {
			tools = append(tools, tool)
		}
	}
	if len(tools) == 0 {
		return nil, fmt.Errorf("plugin %q has no tool", pluginDO.Name)
	}
	if toolID > 0 {
		for _, tool := range tools {
			if tool.ID == toolID {
				return tool, nil
			}
		}
		return nil, fmt.Errorf("plugin %q has no tool %d", pluginDO.Name, toolID)
	}

	if name := strings.TrimSpace(toolName); name != "" {
		for _, tool := range tools {
			if tool.Name == name {
				return tool, nil
			}
		}
		return nil, fmt.Errorf("plugin %q has no tool %q", pluginDO.Name, toolName)
	}

	if len(tools) == 1 {
		return tools[0], nil
	}
	return nil, executor.ErrToolAmbiguous
}
