package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/secret"
	"gorm.io/gorm"
)

func NewProviderDAO(db *gorm.DB) *ProviderDAO {
	return &ProviderDAO{
		query: query.Use(db),
	}
}

type ProviderDAO struct {
	query     *query.Query
	encryptor secret.Encryptor
}

func (dao *ProviderDAO) GetProvider(ctx context.Context, providerID int64) (*entity.Provider, error) {
	providerInfo, err := dao.query.ModelProvider.WithContext(ctx).Where(dao.query.ModelProvider.ID.Eq(providerID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errors.New("provider not found")
	}
	if err != nil {
		return nil, fmt.Errorf("get provider: %w", err)
	}
	return providerPo2Do(providerInfo), nil
}

func (dao *ProviderDAO) DeleteProvider(ctx context.Context, providerID int64) error {
	_, err := dao.query.ModelProvider.WithContext(ctx).Where(dao.query.ModelProvider.ID.Eq(providerID)).Delete()
	if err != nil {
		return fmt.Errorf("delete provider: %w", err)
	}
	return nil
}

func (dao *ProviderDAO) UpdateProviderCredential(ctx context.Context, providerID int64, plainApiKey string) error {
	enc, err := dao.encryptor.Encrypt(plainApiKey)
	if err != nil {
		return fmt.Errorf("encryptor.Encrypt: %w", err)
	}
	_, err = dao.query.ModelProvider.WithContext(ctx).
		Where(dao.query.ModelProvider.ID.Eq(providerID)).
		UpdateSimple(
			dao.query.ModelProvider.APIKey.Value(enc),
			dao.query.ModelProvider.UpdatedAt.Value(time.Now().UnixMilli()),
		)
	if err != nil {
		return fmt.Errorf("dao.query.ModelProvider.Update: %w", err)
	}
	return nil
}

func (dao *ProviderDAO) UpdateProvider(ctx context.Context, providerDO *entity.Provider) error {
	if providerDO.ID <= 0 {
		return fmt.Errorf("update provider: invalid id %d", providerDO.ID)
	}
	providerPO := providerDo2Po(providerDO)
	providerDO.UpdatedAt = time.Now().UnixMilli()
	_, err := dao.query.ModelProvider.WithContext(ctx).
		Where(dao.query.ModelProvider.ID.Eq(providerPO.ID)).
		Select(
			dao.query.ModelProvider.Name,
			dao.query.ModelProvider.Protocol,
			dao.query.ModelProvider.APIProtocol,
			dao.query.ModelProvider.BaseURL,
			dao.query.ModelProvider.UpdatedAt,
		).Updates(providerDO)
	if err != nil {
		return fmt.Errorf("update provider: %w", err)
	}
	return nil
}

func (dao *ProviderDAO) CreateProvider(ctx context.Context, provider *entity.Provider) error {
	providerPO := providerDo2Po(provider)
	err := dao.query.ModelProvider.WithContext(ctx).Create(providerPO)
	if err != nil {
		return fmt.Errorf("create provider failed: %w", err)
	}
	return nil
}

func providerPo2Do(providerPO *model.ModelProvider) *entity.Provider {
	return &entity.Provider{
		ID:          providerPO.ID,
		Name:        providerPO.Name,
		Protocol:    providerPO.Protocol,
		APIProtocol: providerPO.APIProtocol,
		BaseURL:     providerPO.BaseURL,
		APIKey:      providerPO.APIKey,
		Status:      entity.ProviderStatus(providerPO.Status),
		CreatedAt:   providerPO.CreatedAt,
		UpdatedAt:   providerPO.UpdatedAt,
	}
}
func providerDo2Po(providerDO *entity.Provider) *model.ModelProvider {
	return &model.ModelProvider{
		ID:          providerDO.ID,
		Name:        providerDO.Name,
		Protocol:    providerDO.Protocol,
		APIProtocol: providerDO.APIProtocol,
		BaseURL:     providerDO.BaseURL,
		APIKey:      providerDO.APIKey,
		Status:      int32(providerDO.Status),
	}
}
