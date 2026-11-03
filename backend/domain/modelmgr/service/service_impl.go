package service

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/internal/catalog"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/repository"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/ternary"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

type Components struct {
	ProviderRepo repository.ProviderRepository
	ModelRepo    repository.ModelRepository
	Fetcher      ModelListFetcher
}

func NewModelDomain(ctx context.Context, c *Components) ModelService {
	return &serviceImpl{
		Components: c,
	}
}

type serviceImpl struct {
	*Components
}

func (s *serviceImpl) UpdateModel(ctx context.Context, modelDO *entity.Model) error {
	return s.ModelRepo.UpdateModel(ctx, modelDO)
}

func (s *serviceImpl) UpdateModelStatus(ctx context.Context, modelID int64, status int32) error {
	if modelID <= 0 {
		return fmt.Errorf("modelID must be greater than zero")
	}
	modelStatus := entity.ModelStatus(status)
	switch modelStatus {
	case entity.ModelStatusEnabled, entity.ModelStatusDisabled:
	default:
		{
			return fmt.Errorf("model status is %d", modelStatus)
		}
	}
	return s.ModelRepo.UpdateModelStatus(ctx, modelID, status)

}

type SyncResult struct {
	Added   int
	Updated int
}

func (s *serviceImpl) ListProviders(ctx context.Context) ([]*entity.Provider, error) {
	return s.ProviderRepo.ListProviders(ctx)
}

func (s *serviceImpl) SyncProviderModels(ctx context.Context, providerID int64) (*SyncResult, error) {
	if providerID <= 0 {
		return nil, fmt.Errorf("providerID must be greater than zero")
	}
	providerInfo, err := s.ProviderRepo.GetProvider(ctx, providerID)
	if err != nil {
		return nil, errorx.New(errno.ErrProviderNotFoundCode)
	}
	remoteModels, err := s.Fetcher.ListModels(ctx, *providerInfo)
	if err != nil {
		return nil, fmt.Errorf("fetch models failed: %w", err)
	}
	added, err := s.ModelRepo.UpsertModels(ctx, providerID, buildModelsFromRemote(remoteModels, providerID, providerInfo.BaseURL))
	if err != nil {
		return nil, fmt.Errorf("upsert models failed: %w", err)
	}
	return &SyncResult{Added: added, Updated: len(remoteModels) - added}, nil
}

func (s *serviceImpl) CreateProvider(ctx context.Context, providerDO *entity.Provider) error {
	protocol := entity.Protocol(providerDO.Protocol)
	switch protocol {
	case entity.ProtocolOpenAI, entity.ProtocolOllama:
	default:
		return fmt.Errorf("protocol %s not supported", string(protocol))
	}
	if providerDO.Name == "" {
		return fmt.Errorf("provider name is required")
	}
	if providerDO.BaseURL == "" {
		return fmt.Errorf("provider base_url is required")
	}
	return s.ProviderRepo.CreateProvider(ctx, providerDO)
}

func (s *serviceImpl) UpdateProvider(ctx context.Context, providerDO *entity.Provider) error {
	return s.ProviderRepo.UpdateProvider(ctx, providerDO)
}

func (s *serviceImpl) UpdateProviderStatus(ctx context.Context, providerID int64, status int32) error {
	if providerID <= 0 {
		return fmt.Errorf("providerID must be greater than zero")
	}
	providerStatus := entity.ProviderStatus(status)
	switch providerStatus {
	case entity.ProviderStatusDisabled, entity.ProviderStatusEnabled:
	default:
		return fmt.Errorf("provider status %d not supported", status)
	}
	return s.ProviderRepo.UpdateProviderStatus(ctx, providerID, status)
}

func (s *serviceImpl) UpdateProviderCredential(ctx context.Context, providerID int64, plainApiKey string) error {
	if providerID <= 0 {
		return fmt.Errorf("providerID must be greater than zero")
	}
	if plainApiKey == "" {
		return fmt.Errorf("plainApiKey must be not empty")
	}
	return s.ProviderRepo.UpdateProviderCredential(ctx, providerID, plainApiKey)
}

func (s *serviceImpl) GetProvider(ctx context.Context, providerID int64) (*entity.Provider, error) {
	if providerID <= 0 {
		return nil, fmt.Errorf("providerID must be greater than zero")
	}
	return s.ProviderRepo.GetProvider(ctx, providerID)
}

func (s *serviceImpl) DeleteProvider(ctx context.Context, providerID int64) error {
	if providerID <= 0 {
		return fmt.Errorf("providerID must be greater than zero")
	}
	return s.ProviderRepo.DeleteCascade(ctx, providerID)
}

func (s *serviceImpl) GetModel(ctx context.Context, modelID int64) (*entity.Model, error) {
	if modelID <= 0 {
		return nil, fmt.Errorf("modelID must be greater than zero")
	}
	return s.ModelRepo.GetModel(ctx, modelID)
}

func (s *serviceImpl) CreateModel(ctx context.Context, modelDO *entity.Model) error {
	if modelDO.Name == "" {
		return fmt.Errorf("model name is required")
	}
	modelDO.Parameters = defaultParamMeta()
	modelDO.Source = entity.ModelSourceManual
	modelDO.Status = entity.ModelStatusEnabled
	return s.ModelRepo.CreateModel(ctx, modelDO)

}
func (s *serviceImpl) ListModels(ctx context.Context) ([]*entity.Model, error) {
	return s.ModelRepo.ListModels(ctx)
}
func (s *serviceImpl) ListModelsByProvider(ctx context.Context, providerID int64) ([]*entity.Model, error) {
	if providerID <= 0 {
		return nil, fmt.Errorf("providerID must be greater than zero")
	}
	return s.ModelRepo.ListModelsByProvider(ctx, providerID)
}

func (s *serviceImpl) ListModelWithProvider(ctx context.Context) ([]*entity.ModelWithProvider, error) {
	return s.ModelRepo.ListModelWithProvider(ctx)
}

func (s *serviceImpl) ListEnabledModels(ctx context.Context) ([]*entity.Model, error) {
	return s.ModelRepo.ListEnabledModels(ctx)
}

func (s *serviceImpl) DeleteModel(ctx context.Context, modelID int64) error {
	if modelID <= 0 {
		return fmt.Errorf("modelID must be greater than zero")
	}
	return s.ModelRepo.DeleteModel(ctx, modelID)
}

func buildModelsFromRemote(remote []entity.RemoteModel, providerID int64, baseURL string) []*entity.Model {
	models := make([]*entity.Model, 0, len(remote))
	for _, r := range remote {
		if r.Name == "" {
			continue
		}
		localModelEntry := catalog.Lookup(baseURL, r.Name)
		displayName, ctxWin, maxOut := r.DisplayName, r.ContextWindow, r.MaxOutputTokens
		if ctxWin == 0 || displayName == "" || maxOut == 0 {
			displayName, ctxWin, maxOut = localModelEntry.Name, localModelEntry.Limit.Context, localModelEntry.Limit.Output
		}
		models = append(models, &entity.Model{
			Name:            r.Name,
			DisplayName:     ternary.IFElse(displayName == "", r.Name, displayName),
			Type:            guessModelType(r.Name),
			ContextWindow:   ctxWin,
			MaxOutputTokens: maxOut,
			ProviderID:      providerID,
			Capability: entity.Capability{
				FunctionCall: localModelEntry.ToolCall,
				JSONOutput:   localModelEntry.StructuredOutput,
			},
			Parameters: defaultParamMeta(),
			Source:     entity.ModelSourceSynced,
			Status:     entity.ModelStatusEnabled,
			Pricing: entity.Pricing{
				Input:     localModelEntry.Cost.Input,
				Output:    localModelEntry.Cost.Output,
				CacheRead: localModelEntry.Cost.CacheRead,
			},
		})
	}
	return models
}
