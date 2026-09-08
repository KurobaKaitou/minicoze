package repository

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
)

type ProviderRepository interface {
	CreateProvider(ctx context.Context, providerDO *entity.Provider) error
	UpdateProvider(ctx context.Context, providerDO *entity.Provider) error
	UpdateProviderCredential(ctx context.Context, providerID int64, plainApiKey string) error
	GetProvider(ctx context.Context, providerID int64) (*entity.Provider, error)
	DeleteProvider(ctx context.Context, providerID int64) error
}

type ModelRepository interface {
	UpsertModels(ctx context.Context, providerID int64, models []*entity.Model) (int, error)
	GetModel(ctx context.Context, modelID int64) (*entity.Model, error)
	ListModelsByProvider(ctx context.Context, providerID int64) ([]*entity.Model, error)
	ListEnabledModels(ctx context.Context) ([]*entity.Model, error)
	DeleteModel(ctx context.Context, modelID int64) error
}
