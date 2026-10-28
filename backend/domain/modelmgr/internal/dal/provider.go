package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/secret"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewProviderDAO(db *gorm.DB, encryptor secret.Encryptor) *ProviderDAO {
	return &ProviderDAO{
		query:     query.Use(db),
		encryptor: encryptor,
	}
}

type ProviderDAO struct {
	query     *query.Query
	encryptor secret.Encryptor
}

func (dao *ProviderDAO) GetProvider(ctx context.Context, providerID int64) (*entity.Provider, error) {
	providerInfo, err := dao.query.ModelProvider.WithContext(ctx).Where(dao.query.ModelProvider.ID.Eq(providerID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errorx.New(errno.ErrProviderNotFoundCode)
	}
	if err != nil {
		return nil, fmt.Errorf("get provider: %w", err)
	}
	return dao.providerPo2Do(providerInfo)
}

func (dao *ProviderDAO) ListProviders(ctx context.Context) ([]*entity.Provider, error) {
	providers, err := dao.query.ModelProvider.WithContext(ctx).Find()
	if err != nil {
		return nil, fmt.Errorf("list providers: %w", err)
	}
	out := make([]*entity.Provider, 0, len(providers))
	for _, provider := range providers {
		do, err := dao.providerPo2Do(provider)
		if err != nil {
			return nil, err
		}
		out = append(out, do)
	}
	return out, nil
}

func (dao *ProviderDAO) DeleteProvider(ctx context.Context, providerID int64) error {
	_, err := dao.query.ModelProvider.WithContext(ctx).Where(dao.query.ModelProvider.ID.Eq(providerID)).
		Updates(map[string]interface{}{
			"deleted_at": time.Now().UnixMilli(),
		})
	if err != nil {
		return fmt.Errorf("delete provider: %w", err)
	}
	return nil
}

func (dao *ProviderDAO) DeleteCascade(ctx context.Context, providerID int64) error {
	return dao.query.Transaction(func(tx *query.Query) error {
		info, err := tx.ModelProvider.WithContext(ctx).Where(tx.ModelProvider.ID.Eq(providerID)).
			Updates(map[string]interface{}{
				"deleted_at": time.Now().UnixMilli(),
			})
		if err != nil {
			return fmt.Errorf("delete provider: %w", err)
		}
		if info.RowsAffected == 0 {
			return errorx.New(errno.ErrProviderNotFoundCode)
		}
		_, err = tx.ModelInstance.WithContext(ctx).Where(tx.ModelInstance.ProviderID.Eq(providerID)).
			Updates(map[string]interface{}{
				"deleted_at": time.Now().UnixMilli(),
			})
		if err != nil {
			return fmt.Errorf("delete model instance: %w", err)
		}
		return nil
	})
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
		)
	if err != nil {
		return fmt.Errorf("dao.query.ModelProvider.Update: %w", err)
	}
	return nil
}

func (dao *ProviderDAO) UpdateProvider(ctx context.Context, providerDO *entity.Provider) error {
	providerPO := providerDo2Po(providerDO)
	now := time.Now().UnixMilli()
	providerDO.UpdatedAt = now
	res, err := dao.query.ModelProvider.WithContext(ctx).
		Where(dao.query.ModelProvider.ID.Eq(providerPO.ID)).
		Select(
			dao.query.ModelProvider.Name,
			dao.query.ModelProvider.Protocol,
			dao.query.ModelProvider.APIProtocol,
			dao.query.ModelProvider.BaseURL,
			dao.query.ModelProvider.UpdatedAt,
		).Updates(providerPO)
	if err != nil {
		return fmt.Errorf("update provider: %w", err)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("update provider: provider %d not found", providerDO.ID)
	}
	providerDO.UpdatedAt = now
	return nil
}

func (dao *ProviderDAO) UpdateProviderStatus(ctx context.Context, providerID int64, status int32) error {
	_, err := dao.query.ModelProvider.WithContext(ctx).
		Where(dao.query.ModelProvider.ID.Eq(providerID)).
		UpdateSimple(
			dao.query.ModelProvider.Status.Value(status),
		)
	if err != nil {
		return fmt.Errorf("update provider: %w", err)
	}
	return nil
}

func (dao *ProviderDAO) CreateProvider(ctx context.Context, provider *entity.Provider) error {
	providerPO := providerDo2Po(provider)
	enc, err := dao.encryptor.Encrypt(providerPO.APIKey)
	if err != nil {
		return fmt.Errorf("create provider: encrypt api key: %w", err)
	}
	providerPO.APIKey = enc
	err = dao.query.ModelProvider.WithContext(ctx).Create(providerPO)
	if err != nil {
		return fmt.Errorf("create provider failed: %w", err)
	}
	provider.ID = providerPO.ID
	return nil
}

func (dao *ProviderDAO) providerPo2Do(providerPO *model.ModelProvider) (*entity.Provider, error) {
	plain, err := dao.encryptor.Decrypt(providerPO.APIKey)
	if err != nil {
		return nil, fmt.Errorf("decrypt api key: %w", err)
	}
	return &entity.Provider{
		ID:          providerPO.ID,
		Name:        providerPO.Name,
		Protocol:    providerPO.Protocol,
		APIProtocol: providerPO.APIProtocol,
		BaseURL:     providerPO.BaseURL,
		APIKey:      plain,
		Status:      entity.ProviderStatus(providerPO.Status),
		CreatedAt:   providerPO.CreatedAt,
		UpdatedAt:   providerPO.UpdatedAt,
	}, nil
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
