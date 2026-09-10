package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
)

type ModelService interface {
	// provider
	ListProviders(ctx context.Context) ([]*entity.Provider, error)
	CreateProvider(ctx context.Context, providerDO *entity.Provider) error
	UpdateProvider(ctx context.Context, providerDO *entity.Provider) error
	UpdateProviderCredential(ctx context.Context, providerID int64, plaintext string) error
	UpdateProviderStatus(ctx context.Context, providerID int64, status int32) error
	GetProvider(ctx context.Context, providerID int64) (*entity.Provider, error)
	DeleteProvider(ctx context.Context, providerID int64) error

	// model
	GetModel(ctx context.Context, modelID int64) (*entity.Model, error)
	CreateModel(ctx context.Context, modelDO *entity.Model) error
	UpdateModel(ctx context.Context, modelDO *entity.Model) error
	UpdateModelStatus(ctx context.Context, modelID int64, status int32) error
	// sync
	ListModelsByProvider(ctx context.Context, providerID int64) ([]*entity.Model, error)
	ListModelWithProvider(ctx context.Context) ([]*entity.ModelWithProvider, error)
	ListEnabledModels(ctx context.Context) ([]*entity.Model, error)
	DeleteModel(ctx context.Context, modelID int64) error

	SyncProviderModels(ctx context.Context, providerID int64) (*SyncResult, error)
}
