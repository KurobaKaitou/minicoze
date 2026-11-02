package modelmgr

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/api/model/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
	"github.com/KurobaKaitou/minicoze/backend/pkg/secret"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC service.ModelService
}

func (s *ApplicationService) ListModelProviders(ctx context.Context, req *model.ListModelProvidersRequest) (resp *model.ListModelProvidersResponse, err error) {
	providers, err := s.DomainSVC.ListProviders(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]*model.ModelProviderInfo, 0, len(providers))
	for _, provider := range providers {
		out = append(out, s.providerDo2To(provider))
	}
	return &model.ListModelProvidersResponse{
		Data: out,
		Code: 0,
	}, nil
}

func (s *ApplicationService) CreateModelProvider(ctx context.Context, req *model.CreateModelProviderRequest) (resp *model.CreateModelProviderResponse, err error) {
	providerDO := &entity.Provider{
		Name:        req.GetName(),
		Protocol:    req.GetProtocol(),
		APIProtocol: req.GetAPIProtocol(),
		APIKey:      req.GetAPIKey(),
		BaseURL:     req.GetBaseURL(),
	}
	err = s.DomainSVC.CreateProvider(ctx, providerDO)
	if err != nil {
		return nil, err
	}
	providerDO, err = s.DomainSVC.GetProvider(ctx, providerDO.ID)
	if err != nil {
		return nil, err
	}
	return &model.CreateModelProviderResponse{
		Data: s.providerDo2To(providerDO),
		Code: 0,
	}, nil

}

func (s *ApplicationService) UpdateModelProvider(ctx context.Context, req *model.UpdateModelProviderRequest) (resp *model.UpdateModelProviderResponse, err error) {
	providerDO, err := s.DomainSVC.GetProvider(ctx, req.GetProviderID())
	if err != nil {
		return nil, err
	}
	if req.Name != nil && *req.Name == "" {
		return nil, errorx.New(errno.ErrProviderInvalidParamCode, errorx.KV("msg", "name cannot be empty"))
	}
	if req.BaseURL != nil && *req.BaseURL == "" {
		return nil, errorx.New(errno.ErrProviderInvalidParamCode, errorx.KV("msg", "base_url cannot be empty"))
	}
	if req.Protocol != nil {
		switch entity.Protocol(*req.Protocol) {
		case entity.ProtocolOpenAI, entity.ProtocolOllama:
		default:
			return nil, errorx.New(errno.ErrProviderInvalidParamCode, errorx.KV("msg", "protocol not supported"))
		}
	}
	// 合并非密钥字段:只覆盖显式传入的
	if req.Name != nil {
		providerDO.Name = *req.Name
	}
	if req.Protocol != nil {
		providerDO.Protocol = *req.Protocol
	}
	if req.APIProtocol != nil {
		providerDO.APIProtocol = *req.APIProtocol
	}
	if req.BaseURL != nil {
		providerDO.BaseURL = *req.BaseURL
	}
	if err = s.DomainSVC.UpdateProvider(ctx, providerDO); err != nil {
		return nil, err
	}

	// 密钥:只在用户填了新值时更新;空串视为"本次不改"
	if req.APIKey != nil && *req.APIKey != "" {
		if err = s.DomainSVC.UpdateProviderCredential(ctx, req.GetProviderID(), req.GetAPIKey()); err != nil {
			return nil, err
		}
	}

	providerDO, err = s.DomainSVC.GetProvider(ctx, req.GetProviderID())
	if err != nil {
		return nil, err
	}
	return &model.UpdateModelProviderResponse{
		Data: s.providerDo2To(providerDO),
		Code: 0,
	}, nil
}

func (s *ApplicationService) ToggleModelProvider(ctx context.Context, m *model.ToggleModelProviderRequest) (resp *model.ToggleModelProviderResponse, err error) {
	status := entity.ProviderStatusFromEnabled(m.Enabled)
	if err = s.DomainSVC.UpdateProviderStatus(ctx, m.GetProviderID(), int32(status)); err != nil {
		return nil, err
	}
	providerDO, err := s.DomainSVC.GetProvider(ctx, m.GetProviderID())
	if err != nil {
		return nil, err
	}
	return &model.ToggleModelProviderResponse{
		Data: s.providerDo2To(providerDO),
		Code: 0,
	}, nil
}

func (s *ApplicationService) DeleteModelProvider(ctx context.Context, req *model.DeleteModelProviderRequest) (resp *model.DeleteModelProviderResponse, err error) {
	err = s.DomainSVC.DeleteProvider(ctx, req.GetProviderID())
	if err != nil {
		return nil, err
	}
	return &model.DeleteModelProviderResponse{
		Code: 0,
	}, nil
}

func (s *ApplicationService) SyncModels(ctx context.Context, req *model.SyncModelProviderRequest) (resp *model.SyncModelProviderResponse, err error) {
	providerID := req.GetProviderID()
	result, err := s.DomainSVC.SyncProviderModels(ctx, providerID)
	if err != nil {
		return nil, err
	}
	return &model.SyncModelProviderResponse{
		Data: &model.ModelSyncResult{
			Added:   int32(result.Added),
			Updated: int32(result.Updated),
		},
		Code: 0,
	}, nil
}

func (s *ApplicationService) ListModels(ctx context.Context, req *model.ListModelsRequest) (resp *model.ListModelsResponse, err error) {
	modelWithProviderDOs, err := s.DomainSVC.ListModelWithProvider(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]*model.ModelInfo, 0, len(modelWithProviderDOs))
	for _, modelDO := range modelWithProviderDOs {
		out = append(out, modelDo2To(&modelDO.Model, &modelDO.ProviderName))
	}
	return &model.ListModelsResponse{
		Data: out,
		Code: 0,
	}, nil
}

func (s *ApplicationService) CreateModel(ctx context.Context, req *model.CreateModelRequest) (resp *model.CreateModelResponse, err error) {
	modelDO := &entity.Model{
		ProviderID:      req.GetProviderID(),
		Name:            req.GetName(),
		DisplayName:     req.GetDisplayName(),
		Type:            entity.ModelType(req.GetType()),
		ContextWindow:   req.GetContextWindow(),
		MaxOutputTokens: req.GetMaxOutputTokens(),
	}
	capability := req.GetCapability()
	if capability != nil {
		modelDO.Capability = entity.Capability{
			FunctionCall:       ptr.From(capability.FunctionCall),
			JSONOutput:         ptr.From(capability.JSONOutput),
			MultiModal:         ptr.From(capability.MultiModal),
			ImageUnderstanding: ptr.From(capability.ImageUnderstanding),
		}
	}
	err = s.DomainSVC.CreateModel(ctx, modelDO)
	if err != nil {
		return nil, err
	}
	modelDO, err = s.DomainSVC.GetModel(ctx, modelDO.ID)
	if err != nil {
		return nil, err
	}
	return &model.CreateModelResponse{
		Code: 0,
		Data: modelDo2To(modelDO, nil),
	}, nil
}

func (s *ApplicationService) UpdateModel(ctx context.Context, req *model.UpdateModelRequest) (resp *model.UpdateModelResponse, err error) {
	modelDO, err := s.DomainSVC.GetModel(ctx, req.GetModelID())
	if err != nil {
		return nil, err
	}
	if modelDO == nil {
		return nil, errorx.New(errno.ErrModelNotFoundCode)
	}
	if v := req.GetDisplayName(); v != "" {
		modelDO.DisplayName = v
	}
	if v := req.GetType(); v != 0 {
		modelDO.Type = entity.ModelType(v)
	}
	if v := req.GetContextWindow(); v > 0 {
		modelDO.ContextWindow = v
	}
	if v := req.GetMaxOutputTokens(); v > 0 {
		modelDO.MaxOutputTokens = v
	}
	if capability := req.GetCapability(); capability != nil {
		modelDO.Capability = entity.Capability{
			FunctionCall:       ptr.From(capability.FunctionCall),
			JSONOutput:         ptr.From(capability.JSONOutput),
			MultiModal:         ptr.From(capability.MultiModal),
			ImageUnderstanding: ptr.From(capability.ImageUnderstanding),
		}
	}
	if pricing := req.GetPricing(); pricing != nil {
		modelDO.Pricing = entity.Pricing{
			Input:     ptr.From(pricing.Input),
			Output:    ptr.From(pricing.Output),
			CacheRead: ptr.From(pricing.CacheRead),
		}
	}
	if err := s.DomainSVC.UpdateModel(ctx, modelDO); err != nil {
		return nil, err
	}
	modelDO, err = s.DomainSVC.GetModel(ctx, req.GetModelID())
	if err != nil {
		return nil, err
	}
	return &model.UpdateModelResponse{
		Code: 0,
		Data: modelDo2To(modelDO, nil),
	}, nil
}

func (s *ApplicationService) ToggleModel(ctx context.Context, req *model.ToggleModelRequest) (resp *model.ToggleModelResponse, err error) {
	status := entity.ModelStatusFromEnabled(req.GetEnabled())
	err = s.DomainSVC.UpdateModelStatus(ctx, req.GetModelID(), int32(status))
	if err != nil {
		return nil, err
	}
	modelDO, err := s.DomainSVC.GetModel(ctx, req.GetModelID())
	if err != nil {
		return nil, err
	}
	return &model.ToggleModelResponse{
		Code: 0,
		Data: modelDo2To(modelDO, nil),
	}, nil
}

func (s *ApplicationService) DeleteModel(ctx context.Context, req *model.DeleteModelRequest) (resp *model.DeleteModelResponse, err error) {
	err = s.DomainSVC.DeleteModel(ctx, req.GetModelID())
	if err != nil {
		return nil, err
	}
	return &model.DeleteModelResponse{
		Code: 0,
	}, nil
}

func (s *ApplicationService) providerDo2To(providerDO *entity.Provider) *model.ModelProviderInfo {
	return &model.ModelProviderInfo{
		ProviderID:   providerDO.ID,
		Name:         providerDO.Name,
		Protocol:     providerDO.Protocol,
		APIProtocol:  providerDO.APIProtocol,
		APIKeyMasked: secret.MaskAPIKey(providerDO.APIKey),
		BaseURL:      providerDO.BaseURL,
		Status:       int32(providerDO.Status),
		CreatedAt:    providerDO.CreatedAt,
		UpdatedAt:    providerDO.UpdatedAt,
	}
}

func modelDo2To(modelDO *entity.Model, providerName *string) *model.ModelInfo {
	parameters := make([]*model.ModelParameterMeta, 0, len(modelDO.Parameters))
	for _, parameter := range modelDO.Parameters {
		parameters = append(parameters, &model.ModelParameterMeta{
			Name:       parameter.Name,
			Label:      ptr.Of(parameter.Label),
			Type:       parameter.Type,
			Min:        parameter.Min,
			Max:        parameter.Max,
			DefaultVal: parameter.Default,
		})
	}
	return &model.ModelInfo{
		ModelID:         modelDO.ID,
		ProviderID:      modelDO.ProviderID,
		ProviderName:    providerName,
		Name:            modelDO.Name,
		DisplayName:     modelDO.DisplayName,
		Type:            int16(modelDO.Type),
		ContextWindow:   modelDO.ContextWindow,
		MaxOutputTokens: modelDO.MaxOutputTokens,
		Capability: &model.ModelCapability{
			FunctionCall:       ptr.Of(modelDO.Capability.FunctionCall),
			JSONOutput:         ptr.Of(modelDO.Capability.JSONOutput),
			MultiModal:         ptr.Of(modelDO.Capability.MultiModal),
			ImageUnderstanding: ptr.Of(modelDO.Capability.ImageUnderstanding),
		},
		Parameters: parameters,
		Pricing: &model.ModelPricing{
			Input:     ptr.Of(modelDO.Pricing.Input),
			Output:    ptr.Of(modelDO.Pricing.Output),
			CacheRead: ptr.Of(modelDO.Pricing.CacheRead),
		},
		Source:    int16(modelDO.Source),
		Status:    int32(modelDO.Status),
		CreatedAt: modelDO.CreatedAt,
		UpdatedAt: modelDO.UpdatedAt,
	}
}
