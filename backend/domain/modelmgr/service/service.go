package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
)

type Service interface {
	// provider
	CreateProvider(ctx context.Context, providerDO *entity.Provider) error
	UpdateProvider(ctx context.Context, providerDO *entity.Provider) error
	GetProvider(ctx context.Context, providerID int64) (*entity.Provider, error)
	DeleteProvider(ctx context.Context, providerID int64) error

	// model
	GetModel(ctx context.Context, modelID int64) (*entity.Model, error)
	ListModelsByProvider(ctx context.Context, providerID int64) ([]*entity.Model, error)
	ListEnabledModels(ctx context.Context) ([]*entity.Model, error)
	DeleteModel(ctx context.Context, modelID int64) error

	// sync
	SyncProviderModels(ctx context.Context, providerID int64) error
}
