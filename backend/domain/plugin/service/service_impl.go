package service

import (
	"context"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/plugin/repository"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/secret"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

type Components struct {
	IDGen      idgen.IDGenerator
	PluginRepo repository.PluginRepository
	Parser     oparser.Parser
	Executor   oparser.Executor
}

func NewPluginDomain(ctx context.Context, c *Components) PluginService {
	return &serviceImpl{
		Components: c,
	}
}

type serviceImpl struct {
	*Components
}

func (s *serviceImpl) DebugTool(ctx context.Context, params DebugToolParams, userID int64) (*DebugToolResult, error) {
	if params.PluginID <= 0 || params.ToolID <= 0 {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "plugin id and tool id are required"))
	}
	pluginDO, err := s.getOwnedPlugin(ctx, params.PluginID, userID)
	if err != nil {
		return nil, err
	}
	var toolDO *entity.Tool
	for _, tool := range pluginDO.Tool {
		if tool.ID == params.ToolID {
			toolDO = tool
			break
		}
	}
	if toolDO == nil {
		return nil, errorx.New(errno.ErrPluginNotFoundCode, errorx.KV("msg", "tool not found in plugin"))
	}
	res, err := s.Executor.Do(ctx, pluginDO, toolDO, params.Input)
	if err != nil {
		return nil, errorx.WrapByCode(err, errno.ErrPluginInvalidParamCode, errorx.KV("msg", err.Error()))
	}
	return &DebugToolResult{
		Status:   res.Status,
		CostMS:   res.CostMS,
		Method:   res.ReqMethod,
		URL:      res.ReqURL,
		Headers:  res.ReqHeader,
		Body:     res.ReqBody,
		Response: res.RespBody,
		Error:    res.ErrMsg,
	}, nil

}

func (s *serviceImpl) CreatePlugin(ctx context.Context, params CreatePluginParams, userID int64) (*entity.Plugin, error) {
	name := strings.TrimSpace(params.Name)
	if name == "" {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "plugin name is required"))
	}
	if params.SpaceID <= 0 {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "space id is required"))
	}
	pluginDO := &entity.Plugin{
		SpaceID:     params.SpaceID,
		CreatorID:   userID,
		Name:        name,
		Description: params.Description,
		IconURI:     params.IconURI,
		Source:      params.Source,
		Spec:        params.Spec,
		Auth: entity.PluginAuth{
			Type: entity.AuthTypeNone,
		},
	}
	if pluginDO.Spec != "" {
		parsed, err := s.Parser.Parse(ctx, params.Source, params.Spec)
		if err != nil {
			return nil, errorx.WrapByCode(err, errno.ErrPluginInvalidParamCode, errorx.KV("msg", "failed to parse plugin spec:"+err.Error()))
		}
		pluginDO.BaseURL = parsed.BaseURL
		pluginDO.Tool = parsed.Tools
		if pluginDO.Description == "" {
			pluginDO.Description = parsed.Description
		}
	}
	if err := s.PluginRepo.Create(ctx, pluginDO); err != nil {
		return nil, err
	}
	return s.PluginRepo.GetByID(ctx, pluginDO.ID)
}

func (s *serviceImpl) GetPlugin(ctx context.Context, pluginID int64) (*entity.Plugin, error) {
	if pluginID <= 0 {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "plugin id is required"))
	}
	pluginDO, err := s.PluginRepo.GetByID(ctx, pluginID)
	if err != nil {
		return nil, err
	}
	return pluginDO, nil
}

func (s *serviceImpl) GetPlugins(ctx context.Context, pluginIDs []int64) ([]*entity.Plugin, error) {
	if pluginIDs == nil || len(pluginIDs) == 0 {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "plugin ids is required"))
	}
	pluginDOs, err := s.PluginRepo.GetByIDs(ctx, pluginIDs)
	if err != nil {
		return nil, err
	}
	return pluginDOs, nil
}
func (s *serviceImpl) ListPlugins(ctx context.Context, spaceID int64) ([]*entity.Plugin, error) {
	if spaceID <= 0 {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "spaceID is required"))
	}
	return s.PluginRepo.ListBySpace(ctx, spaceID)
}

func (s *serviceImpl) UpdatePluginMeta(ctx context.Context, params UpdatePluginMetaParams, userID int64) (*entity.Plugin, error) {
	if params.PluginID <= 0 {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "plugin id is required"))
	}
	pluginDO, err := s.getOwnedPlugin(ctx, params.PluginID, userID)
	if err != nil {
		return nil, err
	}
	name, description, iconURI := pluginDO.Name, pluginDO.Description, pluginDO.IconURI
	if params.Name != nil {
		if strings.TrimSpace(*params.Name) == "" {
			return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "plugin name is required"))
		}
		name = *params.Name
	}
	if params.Description != nil {
		description = *params.Description
	}
	if params.IconURI != nil {
		iconURI = *params.IconURI
	}
	if err := s.PluginRepo.UpdateMeta(ctx, params.PluginID, name, description, iconURI); err != nil {
		return nil, err
	}
	return s.PluginRepo.GetByID(ctx, params.PluginID)
}

func (s *serviceImpl) UpdatePluginAuth(ctx context.Context, params UpdatePluginAuthParams, userID int64) (*entity.Plugin, error) {
	if params.PluginID <= 0 {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "plugin id is required"))
	}
	pluginDO, err := s.getOwnedPlugin(ctx, params.PluginID, userID)
	if err != nil {
		return nil, err
	}
	if params.Type != entity.AuthTypeNone && params.Type != entity.AuthTypeAPIKey {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "unsupported auth type: "+params.Type))
	}
	pluginAuthDO := entity.PluginAuth{Type: params.Type}
	switch params.Type {
	case entity.AuthTypeNone:
	case entity.AuthTypeAPIKey:
		if params.APIKey == nil {
			// 未传 key = 沿用已存的；没有旧值就明确报错，而不是静默清空
			existAuth := pluginDO.Auth
			if existAuth.Type != entity.AuthTypeAPIKey || existAuth.APIKey == "" {
				return nil, errorx.New(errno.ErrPluginInvalidParamCode,
					errorx.KV("msg", "api_key is required"))
			}
			pluginAuthDO.APIKey = existAuth.APIKey
			pluginAuthDO.KeyMasked = existAuth.KeyMasked
			break
		}
		// 传了值 → 覆盖；传空串 → 清空（零值）
		if apiKey := strings.TrimSpace(*params.APIKey); apiKey != "" {
			pluginAuthDO.APIKey = apiKey
			pluginAuthDO.KeyMasked = secret.MaskAPIKey(apiKey)
		}
	}
	if err := s.PluginRepo.UpdateAuth(ctx, pluginDO.ID, pluginAuthDO); err != nil {
		return nil, err
	}
	return s.PluginRepo.GetByID(ctx, params.PluginID)
}

func (s *serviceImpl) ReimportPlugin(ctx context.Context, params ReimportPluginParams, userID int64) (*entity.Plugin, error) {
	if params.PluginID <= 0 {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "plugin id is required"))
	}
	pluginDO, err := s.getOwnedPlugin(ctx, params.PluginID, userID)
	if err != nil {
		return nil, err
	}
	parsed, err := s.Parser.Parse(ctx, pluginDO.Source, params.Spec)
	if err != nil {
		return nil, errorx.WrapByCode(err, errno.ErrPluginInvalidParamCode, errorx.KV("msg", "failed to parse spec: "+err.Error()))
	}
	if err = s.PluginRepo.UpdateSpec(ctx, params.PluginID, parsed.BaseURL, params.Spec, parsed.Tools); err != nil {
		return nil, err
	}
	return s.PluginRepo.GetByID(ctx, params.PluginID)
}

func (s *serviceImpl) DeletePlugin(ctx context.Context, pluginID, userID int64) error {
	if pluginID <= 0 {
		return errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "plugin id is required"))
	}
	if _, err := s.getOwnedPlugin(ctx, pluginID, userID); err != nil {
		return err
	}
	return s.PluginRepo.Delete(ctx, pluginID)
}

func (s *serviceImpl) getOwnedPlugin(ctx context.Context, pluginID int64, userID int64) (*entity.Plugin, error) {
	pluginDO, err := s.PluginRepo.GetByID(ctx, pluginID)
	if err != nil {
		return nil, err
	}
	if pluginDO.CreatorID != userID {
		return nil, errorx.New(errno.ErrPluginNotFoundCode)
	}
	return pluginDO, nil
}
