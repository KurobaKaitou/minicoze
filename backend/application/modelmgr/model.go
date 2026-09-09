package modelmgr

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/api/model/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/secret"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC service.ModelService
	Encryptor secret.Encryptor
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
	if req.Name != nil && *req.Name != "" {
		return nil, errorx.New(errno.ErrProviderInvalidParamCode, errorx.KV("msg", "name cannot be empty"))
	}
	if req.BaseURL != nil && *req.BaseURL != "" {
		return nil, errorx.New(errno.ErrProviderInvalidParamCode, errorx.KV("msg", "base_url cannot be empty"))
	}
	if req.Protocol != nil {
		switch entity.Protocol(*req.Protocol) {
		case entity.ProtocolOpenAI, entity.ProtocolOllama:
		default:
			return nil, errorx.New(errno.ErrUserInvalidParamCode, errorx.KV("msg", "protocol not supported"))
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
		if err = s.DomainSVC.UpdateProviderCredential(ctx, req.GetProviderID(), *req.APIKey); err != nil {
			return nil, err
		}
	}

	// 回查一次拿最新 UpdatedAt,再脱敏返回
	providerDO, err = s.DomainSVC.GetProvider(ctx, req.GetProviderID())
	if err != nil {
		return nil, err
	}
	return &model.UpdateModelProviderResponse{
		Data: s.providerDo2To(providerDO),
		Code: 0,
	}, nil
}

func (s *ApplicationService) providerDo2To(providerDO *entity.Provider) *model.ModelProviderInfo {
	plain, err := s.Encryptor.Decrypt(providerDO.APIKey)
	if err != nil {
		plain = ""
	}
	return &model.ModelProviderInfo{
		ProviderID:   providerDO.ID,
		Name:         providerDO.Name,
		Protocol:     providerDO.Protocol,
		APIProtocol:  providerDO.APIProtocol,
		APIKeyMasked: secret.MaskAPIKey(plain),
		BaseURL:      providerDO.BaseURL,
		Status:       int32(providerDO.Status),
		CreatedAt:    providerDO.CreatedAt,
		UpdatedAt:    providerDO.UpdatedAt,
	}
}
