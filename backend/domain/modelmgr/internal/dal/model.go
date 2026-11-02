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
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewModelDAO(db *gorm.DB) *ModelDAO {
	return &ModelDAO{
		query: query.Use(db),
	}
}

type ModelDAO struct {
	query *query.Query
}

type modelWithProviderRow struct {
	model.ModelInstance
	ProviderName string `gorm:"column:provider_name"`
}

func (m *ModelDAO) ListModelsByProvider(ctx context.Context, providerID int64) ([]*entity.Model, error) {
	models, err := m.query.ModelInstance.WithContext(ctx).Where(m.query.ModelInstance.ProviderID.Eq(providerID)).Find()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errorx.New(errno.ErrModelNotFoundCode)
	}
	if err != nil {
		return nil, fmt.Errorf("list models: %w", err)
	}
	return slices.Transform(models, modelPo2Do), nil
}

func (m *ModelDAO) UpsertModels(ctx context.Context, providerID int64, models []*entity.Model) (int, error) {
	if len(models) == 0 {
		return 0, errorx.New(errno.ErrModelsNotProvidedCode)
	}
	var names []string
	err := m.query.ModelInstance.WithContext(ctx).Where(m.query.ModelInstance.ProviderID.Eq(providerID)).Pluck(m.query.ModelInstance.Name, &names)
	if err != nil {
		return 0, fmt.Errorf("list existing models: %w", err)
	}
	exists := make(map[string]struct{}, len(names))
	for _, name := range names {
		exists[name] = struct{}{}
	}

	pos := make([]*model.ModelInstance, 0, len(models))
	seen := make(map[string]struct{}, len(models))
	for _, md := range models {
		if md == nil || md.Name == "" {
			continue
		}
		if _, dup := seen[md.Name]; dup {
			continue
		}
		seen[md.Name] = struct{}{}
		if _, ok := exists[md.Name]; ok {
			continue
		}
		po := modelDo2Po(md)
		po.ProviderID = providerID
		pos = append(pos, po)
	}
	if len(pos) == 0 {
		return 0, nil
	}
	err = m.query.ModelInstance.WithContext(ctx).Create(pos...)
	if err != nil {
		return 0, fmt.Errorf("upsert models: %w", err)
	}
	return len(pos), nil
}

func (m *ModelDAO) GetModel(ctx context.Context, modelID int64) (*entity.Model, error) {
	modelInfo, err := m.query.ModelInstance.WithContext(ctx).Where(m.query.ModelInstance.ID.Eq(modelID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errorx.New(errno.ErrModelNotFoundCode)
	}
	if err != nil {
		return nil, fmt.Errorf("get model: %w", err)
	}
	return modelPo2Do(modelInfo), nil
}

func (m *ModelDAO) CreateModel(ctx context.Context, modelDO *entity.Model) error {
	modelPO := modelDo2Po(modelDO)
	err := m.query.ModelInstance.WithContext(ctx).Create(modelPO)
	if err != nil {
		return fmt.Errorf("create model: %w", err)
	}
	modelDO.ID = modelPO.ID
	return nil
}

func (m *ModelDAO) UpdateModel(ctx context.Context, modelDO *entity.Model) error {
	modelPO := modelDo2Po(modelDO)
	modelPO.UpdatedAt = time.Now().UnixMilli()
	res, err := m.query.ModelInstance.WithContext(ctx).Where(m.query.ModelInstance.ID.Eq(modelPO.ID)).Select(
		m.query.ModelInstance.DisplayName,
		m.query.ModelInstance.Type,
		m.query.ModelInstance.ContextWindow,
		m.query.ModelInstance.MaxOutputTokens,
		m.query.ModelInstance.Pricing,
		m.query.ModelInstance.Capability,
		m.query.ModelInstance.UpdatedAt,
	).Updates(modelPO)
	if err != nil {
		return fmt.Errorf("update model: %w", err)
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("update model: model %d not found", modelDO.ID)
	}
	modelDO.UpdatedAt = modelPO.UpdatedAt
	return nil
}

func (m *ModelDAO) UpdateModelStatus(ctx context.Context, modelID int64, status int32) error {
	_, err := m.query.ModelInstance.WithContext(ctx).
		Where(m.query.ModelInstance.ID.Eq(modelID)).
		UpdateSimple(
			m.query.ModelInstance.Status.Value(status),
		)
	if err != nil {
		return fmt.Errorf("update model status: %w", err)
	}
	return nil
}
func (m *ModelDAO) ListModels(ctx context.Context) ([]*entity.Model, error) {
	models, err := m.query.ModelInstance.WithContext(ctx).Find()
	if err != nil {
		return nil, fmt.Errorf("list models: %w", err)
	}
	return slices.Transform(models, modelPo2Do), nil
}

func (m *ModelDAO) ListEnabledModels(ctx context.Context) ([]*entity.Model, error) {
	models, err := m.query.ModelInstance.WithContext(ctx).Where(m.query.ModelInstance.Status.Eq(int32(entity.ModelStatusEnabled))).Find()
	if err != nil {
		return nil, fmt.Errorf("list enabled models: %w", err)
	}
	return slices.Transform(models, modelPo2Do), nil
}

func (m *ModelDAO) ListModelWithProvider(ctx context.Context) ([]*entity.ModelWithProvider, error) {
	var rows []*modelWithProviderRow
	err := m.query.ModelInstance.WithContext(ctx).
		LeftJoin(
			m.query.ModelProvider,
			m.query.ModelInstance.ProviderID.EqCol(m.query.ModelProvider.ID)).
		Select(m.query.ModelInstance.ALL, m.query.ModelProvider.Name.As("provider_name")).
		Order(m.query.ModelInstance.ID).
		Scan(&rows)
	if err != nil {
		return nil, fmt.Errorf("list models: %w", err)
	}
	out := make([]*entity.ModelWithProvider, 0, len(rows))
	for _, row := range rows {
		out = append(out, &entity.ModelWithProvider{
			Model:        *modelPo2Do(&row.ModelInstance),
			ProviderName: row.ProviderName,
		})
	}
	return out, nil
}

func (m *ModelDAO) DeleteModel(ctx context.Context, modelID int64) error {
	_, err := m.query.ModelInstance.WithContext(ctx).Where(m.query.ModelInstance.ID.Eq(modelID)).
		Updates(map[string]interface{}{
			"deleted_at": time.Now().UnixMilli(),
		})
	if err != nil {
		return fmt.Errorf("delete model: %w", err)
	}
	return nil
}

func (m *ModelDAO) DeleteByProvider(ctx context.Context, providerID int64) error {
	_, err := m.query.ModelInstance.WithContext(ctx).Where(m.query.ModelInstance.ProviderID.Eq(providerID)).
		Updates(map[string]interface{}{
			"deleted_at": time.Now().UnixMilli(),
		})
	if err != nil {
		return fmt.Errorf("delete models: %w", err)
	}
	return nil
}
func modelPo2Do(modelPO *model.ModelInstance) *entity.Model {
	var capability entity.Capability
	if modelPO.Capability != nil {
		capability = *modelPO.Capability
	}
	parameters := make([]entity.Parameter, len(modelPO.Parameters))
	for i, parameter := range modelPO.Parameters {
		if parameter != nil {
			parameters[i] = *parameter
		}
	}
	var pricing entity.Pricing
	if modelPO.Pricing != nil {
		pricing = *modelPO.Pricing
	}
	return &entity.Model{
		ID:              modelPO.ID,
		ProviderID:      modelPO.ProviderID,
		Name:            modelPO.Name,
		DisplayName:     modelPO.DisplayName,
		Type:            entity.ModelType(modelPO.Type),
		ContextWindow:   modelPO.ContextWindow,
		MaxOutputTokens: modelPO.MaxOutputTokens,
		Capability:      capability,
		Parameters:      parameters,
		Pricing:         pricing,
		Source:          entity.ModelSource(modelPO.Source),
		Status:          entity.ModelStatus(modelPO.Status),
		CreatedAt:       modelPO.CreatedAt,
		UpdatedAt:       modelPO.UpdatedAt,
	}
}
func modelDo2Po(modelDO *entity.Model) *model.ModelInstance {
	return &model.ModelInstance{
		ID:              modelDO.ID,
		ProviderID:      modelDO.ProviderID,
		Name:            modelDO.Name,
		DisplayName:     modelDO.DisplayName,
		Type:            int16(modelDO.Type),
		ContextWindow:   modelDO.ContextWindow,
		MaxOutputTokens: modelDO.MaxOutputTokens,
		Capability:      &modelDO.Capability,
		Parameters:      paramsToPO(modelDO.Parameters),
		Pricing:         &modelDO.Pricing,
		Source:          int16(modelDO.Source),
		Status:          int32(modelDO.Status),
	}
}

func paramsToPO(params []entity.Parameter) []*entity.Parameter {
	parameters := make([]*entity.Parameter, len(params))
	for idx := range params {
		parameters[idx] = &params[idx]
	}
	return parameters
}
