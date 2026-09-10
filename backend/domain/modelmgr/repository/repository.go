package repository

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/internal/dal"
	"github.com/KurobaKaitou/minicoze/backend/pkg/secret"
	"gorm.io/gorm"
)

func NewProviderRepo(db *gorm.DB, enc secret.Encryptor) ProviderRepository {
	return dal.NewProviderDAO(db, enc)
}

func NewModelRepo(db *gorm.DB) ModelRepository {
	return dal.NewModelDAO(db)
}

type ProviderRepository interface {
	ListProviders(ctx context.Context) ([]*entity.Provider, error)
	CreateProvider(ctx context.Context, providerDO *entity.Provider) error
	UpdateProvider(ctx context.Context, providerDO *entity.Provider) error
	UpdateProviderStatus(ctx context.Context, providerID int64, status int32) error
	UpdateProviderCredential(ctx context.Context, providerID int64, plainApiKey string) error
	GetProvider(ctx context.Context, providerID int64) (*entity.Provider, error)
	DeleteProvider(ctx context.Context, providerID int64) error
	DeleteCascade(ctx context.Context, providerID int64) error
}

type ModelRepository interface {
	UpsertModels(ctx context.Context, providerID int64, models []*entity.Model) (int, error)
	CreateModel(ctx context.Context, modelDO *entity.Model) error
	GetModel(ctx context.Context, modelID int64) (*entity.Model, error)
	UpdateModel(ctx context.Context, modelDO *entity.Model) error
	UpdateModelStatus(ctx context.Context, modelID int64, status int32) error
	ListModelsByProvider(ctx context.Context, providerID int64) ([]*entity.Model, error)
	ListModelWithProvider(ctx context.Context) ([]*entity.ModelWithProvider, error)
	ListEnabledModels(ctx context.Context) ([]*entity.Model, error)
	DeleteModel(ctx context.Context, modelID int64) error
	DeleteByProvider(ctx context.Context, providerID int64) error
	ListModels(ctx context.Context) ([]*entity.Model, error)
}
