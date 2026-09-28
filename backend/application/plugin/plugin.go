package plugin

import (
	"context"
	"strings"
	"time"

	plugin "github.com/KurobaKaitou/minicoze/backend/api/model/plugin"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
	pluginService "github.com/KurobaKaitou/minicoze/backend/domain/plugin/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/llm"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/cloudwego/eino/schema"
)

var ApplicationSVC = &ApplicationService{}

const aiGenerateTimeout = 60 * time.Second

const aiSpecSystemPrompt = `你是一个 OpenAPI 3.0 文档生成器。
用户会用自然语言描述一个 HTTP 服务,你要输出一份**可直接解析的 OpenAPI 3.0 JSON 文档**。

硬性要求:
1. 只输出 JSON,不要 markdown 代码块,不要任何解释文字
2. 顶层必须有 "openapi": "3.0.3"
3. "servers" 给一个占位的 https 地址
4. "paths" 下每个 operation 必须有 operationId(合法标识符)、summary、description
5. description 要写清「这个接口做什么、什么时候该用它」——
   它会直接成为给模型看的工具描述,决定调用准确率
6. parameters 里每个参数要有 name / in / required / schema.type / description
7. 地址和参数名无法确定时用合理占位,并在 description 里说明`

type ApplicationService struct {
	DomainSVC pluginService.PluginService
	UserSVC   userService.UserService
	ModelSVC  modelmgr.ModelService
}

func (s *ApplicationService) CreatePlugin(ctx context.Context, req *plugin.CreatePluginRequest) (resp *plugin.CreatePluginResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	pluginDO, err := s.DomainSVC.CreatePlugin(ctx, pluginService.CreatePluginParams{
		SpaceID:     req.GetSpaceID(),
		Name:        req.GetName(),
		Description: req.GetDescription(),
		IconURI:     req.GetIconURI(),
		Source:      req.GetSource(),
		Spec:        req.GetSpec(),
	}, uid)
	if err != nil {
		return nil, err
	}
	return &plugin.CreatePluginResponse{
		Code: 0,
		Data: pluginDo2To(pluginDO),
	}, nil
}

func (s *ApplicationService) GetPlugin(ctx context.Context, req *plugin.GetPluginRequest) (resp *plugin.GetPluginResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	pluginDO, err := s.DomainSVC.GetPlugin(ctx, req.GetPluginID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, pluginDO.SpaceID, uid); err != nil {
		return nil, err
	}
	return &plugin.GetPluginResponse{
		Code: 0,
		Data: pluginDo2To(pluginDO),
	}, nil
}

func (s *ApplicationService) ListPlugins(ctx context.Context, req *plugin.ListPluginsRequest) (resp *plugin.ListPluginsResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	pluginDOs, err := s.DomainSVC.ListPlugins(ctx, req.GetSpaceID())
	if err != nil {
		return nil, err
	}

	infos := slices.Transform(pluginDOs, pluginDo2SummaryInfo)
	if infos == nil {
		infos = make([]*plugin.PluginSummaryInfo, 0)
	}
	return &plugin.ListPluginsResponse{
		Code: 0,
		Data: infos,
	}, nil
}

func (s *ApplicationService) UpdatePlugin(ctx context.Context, req *plugin.UpdatePluginRequest) (resp *plugin.UpdatePluginResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	pluginDO, err := s.DomainSVC.UpdatePluginMeta(ctx, pluginService.UpdatePluginMetaParams{
		PluginID:    req.GetPluginID(),
		Name:        req.Name,
		Description: req.Description,
		IconURI:     req.IconURI,
	}, uid)
	if err != nil {
		return nil, err
	}
	return &plugin.UpdatePluginResponse{
		Code: 0,
		Data: pluginDo2To(pluginDO),
	}, nil
}

func (s *ApplicationService) UpdatePluginAuth(ctx context.Context, req *plugin.UpdatePluginAuthRequest) (resp *plugin.UpdatePluginAuthResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	pluginDO, err := s.DomainSVC.UpdatePluginAuth(ctx, pluginService.UpdatePluginAuthParams{
		PluginID: req.GetPluginID(),
		Type:     req.GetType(),
		APIKey:   req.APIKey,
	}, uid)
	if err != nil {
		return nil, err
	}
	return &plugin.UpdatePluginAuthResponse{
		Code: 0,
		Data: pluginDo2To(pluginDO),
	}, nil
}

func (s *ApplicationService) ReimportPlugin(ctx context.Context, req *plugin.ReimportPluginRequest) (resp *plugin.ReimportPluginResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	pluginDO, err := s.DomainSVC.ReimportPlugin(ctx, pluginService.ReimportPluginParams{
		PluginID: req.GetPluginID(),
		Spec:     req.GetSpec(),
	}, uid)
	if err != nil {
		return nil, err
	}
	return &plugin.ReimportPluginResponse{
		Code: 0,
		Data: pluginDo2To(pluginDO),
	}, nil
}

func (s *ApplicationService) DeletePlugin(ctx context.Context, req *plugin.DeletePluginRequest) (resp *plugin.DeletePluginResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err = s.DomainSVC.DeletePlugin(ctx, req.GetPluginID(), uid); err != nil {
		return nil, err
	}
	return &plugin.DeletePluginResponse{
		Code: 0,
	}, nil
}

func (s *ApplicationService) DebugTool(ctx context.Context, req *plugin.DebugToolRequest) (resp *plugin.DebugToolResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	res, err := s.DomainSVC.DebugTool(ctx, pluginService.DebugToolParams{
		PluginID: req.GetPluginID(),
		ToolID:   req.GetToolID(),
		Input:    req.GetInput(),
	}, uid)
	if err != nil {
		return nil, err
	}
	return &plugin.DebugToolResponse{
		Code: 0,
		Data: debugDo2To(res),
	}, nil
}

func (s *ApplicationService) AIGeneratePlugin(ctx context.Context, req *plugin.AIGeneratePluginRequest) (resp *plugin.AIGeneratePluginResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	description := strings.TrimSpace(req.GetDescription())
	if description == "" {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "description is required"))
	}
	models, err := s.ModelSVC.ListEnabledModels(ctx)
	if err != nil {
		return nil, err
	}
	if len(models) == 0 {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "no enabled model, add one in model management first"))
	}
	modelDO := models[0]
	provider, err := s.ModelSVC.GetProvider(ctx, modelDO.ProviderID)
	if err != nil {
		return nil, err
	}
	chatModel, err := llm.BuildChatModel(ctx, llm.BuildParams{
		Protocol: provider.Protocol,
		BaseURL:  provider.BaseURL,
		APIKey:   provider.APIKey,
		Model:    modelDO.Name,
	})
	if err != nil {
		return nil, err
	}

	getCtx, cancel := context.WithTimeout(ctx, aiGenerateTimeout)
	defer cancel()
	msg, err := chatModel.Generate(getCtx, []*schema.Message{
		{Role: schema.System, Content: aiSpecSystemPrompt},
		{Role: schema.User, Content: description},
	})
	if err != nil {
		return nil, errorx.WrapByCode(err, errno.ErrPluginInvalidParamCode,
			errorx.KV("msg", "generate spec failed: "+err.Error()))
	}
	spec := stripCodeFence(msg.Content)
	if spec == "" {
		return nil, errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "model returned an empty spec"))
	}

	pluginDO, err := s.DomainSVC.CreatePlugin(ctx, pluginService.CreatePluginParams{
		SpaceID:     req.GetSpaceID(),
		Name:        aiPluginName(description),
		Description: description,
		Source:      "openapi",
		Spec:        spec,
	}, uid)
	if err != nil {
		return nil, err
	}
	return &plugin.AIGeneratePluginResponse{
		Code: 0,
		Data: pluginDo2To(pluginDO),
	}, nil
}

func stripCodeFence(s string) string {
	s = strings.TrimSpace(s)
	if !strings.HasPrefix(s, "```") {
		return s
	}
	s = strings.TrimPrefix(s, "```")
	s = strings.TrimPrefix(s, "json")
	if i := strings.LastIndex(s, "```"); i >= 0 {
		s = s[:i]
	}
	return strings.TrimSpace(s)
}

func aiPluginName(description string) string {
	const maxRunes = 20
	runes := []rune(description)
	if len(runes) > maxRunes {
		runes = runes[:maxRunes]
	}
	return "AI 生成 · " + string(runes)
}

func pluginDo2To(pluginDO *entity.Plugin) *plugin.PluginInfo {
	// tools 是 IDL 里的 required list,但 thriftgo 不强制:切片为 nil 时会序列化成
	// "tools": null,前端 p.tools.length / .map 会把整页打崩(不是只崩一张卡片)。
	// nil 的来源在 DAL:ListBySpace 用 map[pluginID][]toolPO 分组,没有工具的插件
	// 取到的是 map 的零值 nil,再经 slices.Transform(nil, ...) 仍是 nil。
	// 契约要求这里是数组,所以在出口这一层收敛成 []。
	tools := slices.Transform(pluginDO.Tool, toolDo2To)
	if tools == nil {
		tools = make([]*plugin.PluginToolInfo, 0)
	}
	return &plugin.PluginInfo{
		PluginID:    pluginDO.ID,
		SpaceID:     pluginDO.SpaceID,
		Name:        pluginDO.Name,
		Description: pluginDO.Description,
		IconURI:     pluginDO.IconURI,
		Source:      pluginDO.Source,
		BaseURL:     pluginDO.BaseURL,
		Spec:        pluginDO.Spec,
		Tools:       tools,
		Auth:        authDo2To(pluginDO.Auth),
		CreatedAt:   pluginDO.CreatedAt,
		UpdatedAt:   pluginDO.UpdatedAt,
	}
}

func pluginDo2SummaryInfo(pluginDO *entity.Plugin) *plugin.PluginSummaryInfo {
	tools := slices.Transform(pluginDO.Tool, toolDo2Summary)
	if tools == nil {
		tools = make([]*plugin.PluginToolSummary, 0)
	}
	return &plugin.PluginSummaryInfo{
		PluginID:    pluginDO.ID,
		SpaceID:     pluginDO.SpaceID,
		Name:        pluginDO.Name,
		Description: pluginDO.Description,
		IconURI:     pluginDO.IconURI,
		Source:      pluginDO.Source,
		BaseURL:     pluginDO.BaseURL,
		Tools:       tools,
		Auth:        authDo2To(pluginDO.Auth),
		CreatedAt:   pluginDO.CreatedAt,
		UpdatedAt:   pluginDO.UpdatedAt,
	}
}
func debugDo2To(res *pluginService.DebugToolResult) *plugin.ToolDebugInfo {
	info := &plugin.ToolDebugInfo{
		Status: int32(res.Status), // ⚠️ 域里是 int,IDL 生成的是 int32,必须显式转
		CostMs: res.CostMS,
		Request: &plugin.DebugRequestInfo{
			Method:  res.Method,
			URL:     res.URL,
			Headers: res.Headers, // map[string]string,nil 时会被 omitempty 省掉
		},
		Response: res.Response,
	}
	// Body / Error 在 IDL 里是 optional(*string):只在有值时填,
	// 别塞 &"" —— omitempty 对非 nil 指针不生效,会如实发出一个空字符串
	if res.Body != "" {
		info.Request.Body = &res.Body
	}
	if res.Error != "" {
		info.Error = &res.Error
	}
	return info
}

func authDo2To(authDO entity.PluginAuth) *plugin.PluginAuthInfo {
	authTO := &plugin.PluginAuthInfo{Type: authDO.Type}
	if authDO.KeyMasked != "" {
		authTO.KeyMasked = &authDO.KeyMasked
	}
	return authTO
}

func toolDo2To(toolDO *entity.Tool) *plugin.PluginToolInfo {
	params := toolDO.Schema.Parameters
	toolParams := make([]*plugin.ToolParam, 0, len(params))
	for _, param := range params {
		toolParam := &plugin.ToolParam{
			Name:     param.Name,
			In:       param.In,
			Type:     param.Type,
			Required: param.Required,
		}
		if param.Description != "" {
			toolParam.Description = &param.Description
		}
		toolParams = append(toolParams, toolParam)
	}
	return &plugin.PluginToolInfo{
		ToolID:      toolDO.ID,
		PluginID:    toolDO.PluginID,
		Name:        toolDO.Name,
		Description: toolDO.Description,
		Params:      toolDO.Params,
		Method:      toolDO.Method,
		SubURL:      toolDO.SubURL,
		Schema:      toolParams,
	}
}

func toolDo2Summary(toolDO *entity.Tool) *plugin.PluginToolSummary {
	return &plugin.PluginToolSummary{
		ToolID:      toolDO.ID,
		PluginID:    toolDO.PluginID,
		Name:        toolDO.Name,
		Description: toolDO.Description,
		Params:      toolDO.Params,
		Method:      toolDO.Method,
		SubURL:      toolDO.SubURL,
	}
}
