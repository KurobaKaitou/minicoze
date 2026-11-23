package toolcall

import (
	"context"
	"fmt"
	"strings"

	pluginEntity "github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/cloudwego/eino/components/tool"
	"github.com/cloudwego/eino/schema"
)

const maxResultChars = 4000

type Binding struct {
	PluginName string
	PluginDO   *pluginEntity.Plugin
	ToolDO     *pluginEntity.Tool
	ToolInfo   *schema.ToolInfo
	CallName   string

	exec   oparser.Executor
	custom InvokeFunc
}

type InvokeFunc func(ctx context.Context, argumentsJSON string) *InvokeResult

type InvokeResult struct {
	Text   string
	Status int
	CostMS int64
	ErrMsg string

	RefID string
}

func BuildBindings(pluginDO *pluginEntity.Plugin, exec oparser.Executor) (bindings []*Binding) {
	if pluginDO == nil || len(pluginDO.Tool) == 0 {
		return nil
	}
	bindings = make([]*Binding, 0, len(pluginDO.Tool))
	for _, bindTool := range pluginDO.Tool {
		if bindTool == nil || bindTool.Name == "" {
			continue
		}
		binding := &Binding{
			PluginName: pluginDO.Name,
			PluginDO:   pluginDO,
			ToolDO:     bindTool,
			exec:       exec,
		}
		binding.CallName = buildCallName(pluginDO.ID, bindTool.Name)
		binding.ToolInfo = buildToolInfo(binding)
		bindings = append(bindings, binding)
	}
	return bindings
}

func NewWorkflowBinding(callName, displayName, description string, params map[string]*schema.ParameterInfo, custom InvokeFunc) *Binding {
	toolInfo := &schema.ToolInfo{
		Name: callName,
		Desc: description,
		Extra: map[string]any{
			"kind":         "workflow",
			"display_name": displayName,
		},
	}
	if len(params) > 0 {
		toolInfo.ParamsOneOf = schema.NewParamsOneOfByParams(params)
	}
	return &Binding{
		PluginName: "",
		CallName:   callName,
		ToolInfo:   toolInfo,
		custom:     custom,
	}

}

func ToolInfos(bindings []*Binding) []*schema.ToolInfo {
	return slices.Transform(bindings, func(binding *Binding) *schema.ToolInfo {
		return binding.ToolInfo
	})
}

func IndexByName(bindings []*Binding) map[string]*Binding {
	m := make(map[string]*Binding, len(bindings))
	for _, binding := range bindings {
		m[binding.CallName] = binding
	}
	return m
}

func Names(bindings []*Binding) string {
	names := slices.Transform(bindings, func(binding *Binding) string {
		return binding.CallName
	})
	return strings.Join(names, ", ")
}

func (b *Binding) Invoke(ctx context.Context, argumentsInJson string) *InvokeResult {
	if b.custom != nil {
		return b.custom(ctx, argumentsInJson)
	}
	res, err := b.exec.Do(ctx, b.PluginDO, b.ToolDO, argumentsInJson)
	if err != nil {
		return &InvokeResult{
			Text:   "调用失败 (参数或配置有误): " + err.Error(),
			ErrMsg: err.Error(),
		}
	}
	return &InvokeResult{
		Text:   formatResult(res),
		Status: res.Status,
		CostMS: res.CostMS,
		ErrMsg: res.ErrMsg,
	}
}

func (b *Binding) Info(ctx context.Context) (*schema.ToolInfo, error) {
	return b.ToolInfo, nil
}

func (b *Binding) InvokableRun(ctx context.Context, argumentsInJSON string, _ ...tool.Option) (string, error) {
	return b.Invoke(ctx, argumentsInJSON).Text, nil
}

func buildCallName(pluginID int64, toolName string) string {
	safe := strings.Map(func(r rune) rune {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '_':
			return r
		default:
			return '_'
		}
	}, toolName)
	return fmt.Sprintf("p%d_%s", pluginID, safe)
}

func buildToolInfo(binding *Binding) *schema.ToolInfo {
	if binding.PluginDO == nil || binding.ToolDO == nil {
		return binding.ToolInfo
	}
	info := &schema.ToolInfo{
		Name: binding.CallName,
		Desc: buildDesc(binding),
		Extra: map[string]any{
			"plugin_id": binding.PluginDO.ID,
			"tool_id":   binding.ToolDO.ID,
			"method":    binding.ToolDO.Method,
			"sub_url":   binding.ToolDO.SubURL,
		},
	}
	parameters := binding.ToolDO.Schema.Parameters
	if len(parameters) > 0 {
		m := make(map[string]*schema.ParameterInfo, len(parameters))
		for _, parameter := range parameters {
			m[parameter.Name] = &schema.ParameterInfo{
				Type:     toDataType(parameter.Type),
				Desc:     parameter.Description,
				Required: parameter.Required,
			}
		}
		info.ParamsOneOf = schema.NewParamsOneOfByParams(m)
	}
	return info
}

func buildDesc(binding *Binding) string {
	desc := strings.TrimSpace(binding.ToolDO.Description)
	if desc == "" {
		desc = binding.ToolDO.Name
	}
	return fmt.Sprintf("[%s] %s", binding.PluginName, desc)
}

func toDataType(t string) schema.DataType {
	switch strings.ToLower(strings.TrimSpace(t)) {
	case "integer":
		return schema.Integer
	case "number":
		return schema.Number
	case "boolean":
		return schema.Boolean
	case "array":
		return schema.Array
	case "object":
		return schema.Object
	default:
		return schema.String
	}
}

func formatResult(res *oparser.Result) string {
	var b strings.Builder
	if res.Status == 0 {
		_, _ = fmt.Fprintf(&b, "请求未送达 (%dms)", res.CostMS)
	} else {
		_, _ = fmt.Fprintf(&b, "HTTP %d (%dms)", res.Status, res.CostMS)
	}
	if res.ErrMsg != "" {
		b.WriteString(" | " + res.ErrMsg)
	}
	b.WriteString("\n")
	body := res.RespBody
	if runes := []rune(body); len(runes) > maxResultChars {
		body = string(runes[:maxResultChars]) + "...(响应过长,已截断)"
	}
	if body == "" {
		body = "(空响应)"
	}
	b.WriteString(body)
	return b.String()
}
