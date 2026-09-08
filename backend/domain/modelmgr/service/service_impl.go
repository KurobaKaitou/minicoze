package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/repository"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
)

type Components struct {
	IDGen        idgen.IDGenerator
	ProviderRepo repository.ProviderRepository
	ModelRepo    repository.ModelRepository
}

func NewModelDomain(ctx context.Context, c *Components) Service {
	return &serviceImpl{
		Components: c,
	}
}

type serviceImpl struct {
	*Components
}

type SyncResult struct {
	Added   int
	Updated int
}

func (s *serviceImpl) SyncProviderModels(ctx context.Context, providerID int64) error {
	//TODO implement me
	panic("implement me")
}

func (s *serviceImpl) CreateProvider(ctx context.Context, providerDO *entity.Provider) error {
	return s.ProviderRepo.CreateProvider(ctx, providerDO)
}

func (s *serviceImpl) UpdateProvider(ctx context.Context, providerDO *entity.Provider) error {
	return s.ProviderRepo.UpdateProvider(ctx, providerDO)
}

func (s *serviceImpl) UpdateProviderCredential(ctx context.Context, providerID int64, plainApiKey string) error {
	return s.ProviderRepo.UpdateProviderCredential(ctx, providerID, plainApiKey)
}

func (s *serviceImpl) GetProvider(ctx context.Context, providerID int64) (*entity.Provider, error) {
	return s.ProviderRepo.GetProvider(ctx, providerID)
}

func (s *serviceImpl) DeleteProvider(ctx context.Context, providerID int64) error {
	return s.ProviderRepo.DeleteProvider(ctx, providerID)
}

func (s *serviceImpl) GetModel(ctx context.Context, modelID int64) (*entity.Model, error) {
	return s.ModelRepo.GetModel(ctx, modelID)
}

func (s *serviceImpl) ListModelsByProvider(ctx context.Context, providerID int64) ([]*entity.Model, error) {
	return s.ModelRepo.ListModelsByProvider(ctx, providerID)
}

func (s *serviceImpl) ListEnabledModels(ctx context.Context) ([]*entity.Model, error) {
	return s.ModelRepo.ListEnabledModels(ctx)
}

func (s *serviceImpl) DeleteModel(ctx context.Context, modelID int64) error {
	return s.ModelRepo.DeleteModel(ctx, modelID)
}
