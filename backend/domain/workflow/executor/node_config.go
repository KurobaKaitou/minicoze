package executor

import (
	"fmt"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/pkg/conv"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

const (
	defaultKnowledgeTopK = 5
	maxKnowledgeTopK     = 20
)

func configError(nodeID, format string, a ...any) error {
	return errorx.New(errno.ErrWorkflowNodeConfigCode, errorx.KV("node", nodeID), errorx.KVf("msg", format, a...))
}

func runtimeError(nodeID, action string, err error) error {
	return errorx.New(errno.ErrWorkflowNodeRuntimeCode, errorx.KV("node", nodeID), errorx.KVf("msg", "%s: %v", action, err))
}

func configMap(config map[string]any) map[string]any {
	if config == nil {
		return map[string]any{}
	}
	return config
}

func configString(config map[string]any, key string) string {
	switch value := config[key].(type) {
	case nil:
		return ""
	case string:
		return strings.TrimSpace(value)
	default:
		return strings.TrimSpace(fmt.Sprint(value))
	}
}

func configBool(config map[string]any, key string) bool {
	switch value := config[key].(type) {
	case bool:
		return value
	case string:
		return strings.EqualFold(strings.TrimSpace(value), "true")
	default:
		return false
	}
}

type startInput struct {
	Name     string
	Type     string
	Required bool
	Default  any
}

func parseStartInputs(config map[string]any) []startInput {
	raw, _ := configMap(config)["inputs"].([]any)
	out := make([]startInput, 0, len(raw))
	seen := make(map[string]bool, len(raw))
	for _, item := range raw {
		entry, ok := item.(map[string]any)
		if !ok {
			continue
		}
		name := configString(entry, "name")
		if name == "" || seen[name] {
			continue
		}
		seen[name] = true
		out = append(out, startInput{
			Name:     name,
			Type:     configString(entry, "type"),
			Required: configBool(entry, "required"),
			Default:  entry["default"],
		})
	}
	return out
}

func validateStartInputs(node *Node) error {
	raw, ok := configMap(node.Config)["inputs"]
	if !ok {
		return nil
	}
	list, ok := raw.([]any)
	if !ok {
		return configError(node.ID, "start inputs must be a list")
	}
	seen := make(map[string]bool, len(list))
	for _, item := range list {
		entry, ok := item.(map[string]any)
		if !ok {
			return configError(node.ID, "start input must be an object")
		}
		name := configString(entry, "name")
		if name == "" {
			return configError(node.ID, "start input name is empty")
		}
		if seen[name] {
			return configError(node.ID, "duplicate start input: %s", name)
		}
		seen[name] = true
	}
	return nil
}

type llmConfig struct {
	ModelID      int64
	Prompt       string
	SystemPrompt string
	Temperature  *float64
	TopP         *float64
	MaxTokens    *int64
}

func parseLLMConfig(node *Node) (*llmConfig, error) {
	config := configMap(node.Config)
	modelID, ok := conv.ToInt64(config["model_id"])
	if !ok || modelID <= 0 {
		return nil, configError(node.ID, "llm node needs a valid model_id")
	}
	prompt := configString(config, "prompt")
	if prompt == "" {
		return nil, configError(node.ID, "llm node prompt is empty")
	}
	out := &llmConfig{
		ModelID:      modelID,
		Prompt:       prompt,
		SystemPrompt: configString(config, "system_prompt"),
	}
	if value, ok := conv.ToFloat64(config["temperature"]); ok {
		if value < 0 || value > 2 {
			return nil, configError(node.ID, "llm node temperature must be between 0 and 2")
		}
		out.Temperature = &value
	}
	if value, ok := conv.ToFloat64(config["top_p"]); ok {
		if value < 0 || value > 1 {
			return nil, configError(node.ID, "llm node top_p must be between 0 and 1")
		}
		out.TopP = &value
	}
	if value, ok := conv.ToInt64(config["max_tokens"]); ok {
		if value <= 0 {
			return nil, configError(node.ID, "llm node max_tokens must be positive")
		}
		out.MaxTokens = &value
	}
	return out, nil
}

type knowledgeConfig struct {
	KnowledgeIDs []int64
	Query        string
	TopK         int32
	MinRerank    *float32
}

func parseKnowledgeConfig(node *Node) (*knowledgeConfig, error) {
	config := configMap(node.Config)
	raw, _ := config["knowledge_ids"].([]any)
	knowledgeIDs := make([]int64, 0, len(raw))
	seen := make(map[int64]bool, len(raw))
	for _, item := range raw {
		knowledgeID, ok := conv.ToInt64(item)
		if !ok || knowledgeID <= 0 {
			return nil, configError(node.ID, "knowledge node needs a valid knowledge id: %v", item)
		}
		if seen[knowledgeID] {
			continue
		}
		seen[knowledgeID] = true
		knowledgeIDs = append(knowledgeIDs, knowledgeID)
	}
	if len(knowledgeIDs) == 0 {
		return nil, configError(node.ID, "knowledge node needs at least one knowledge id")
	}
	query := configString(config, "query")
	if query == "" {
		return nil, configError(node.ID, "knowledge node query is empty")
	}
	topK := int32(defaultKnowledgeTopK)
	if value, ok := conv.ToInt64(config["top_k"]); ok {
		if value < 1 || value > maxKnowledgeTopK {
			return nil, configError(node.ID, "knowledge node top_k must be between 1 and %d", maxKnowledgeTopK)
		}
		topK = int32(value)
	}
	out := &knowledgeConfig{
		KnowledgeIDs: knowledgeIDs,
		Query:        query,
		TopK:         topK,
	}
	if value, ok := conv.ToFloat64(config["min_rerank"]); ok {
		if value < 0 || value > 1 {
			return nil, configError(node.ID, "knowledge node min_rank must be between 0 and 1")
		}
		rerank := float32(value)
		out.MinRerank = &rerank
	}
	return out, nil
}

type pluginConfig struct {
	PluginID int64
	ToolID   int64
	ToolName string
	Params   string
}

func parsePluginConfig(node *Node) (*pluginConfig, error) {
	config := configMap(node.Config)
	pluginID, ok := conv.ToInt64(config["plugin_id"])
	if !ok || pluginID <= 0 {
		return nil, configError(node.ID, "plugin node needs a valid plugin id")
	}
	out := &pluginConfig{
		PluginID: pluginID,
		ToolName: configString(config, "tool_name"),
		Params:   configString(config, "params"),
	}
	if value, ok := conv.ToInt64(config["tool_id"]); ok {
		out.ToolID = value
	}
	return out, nil
}

func (c *Graph) validateNodeConfigs() error {
	for _, node := range c.Nodes {
		if node == nil {
			continue
		}
		switch node.Type {
		case NodeTypeStart:
			if err := validateStartInputs(node); err != nil {
				return err
			}
		case NodeTypeLLM:
			config, err := parseLLMConfig(node)
			if err != nil {
				return err
			}
			if err := ValidateTemplate(c, node.ID, "prompt", config.Prompt); err != nil {
				return err
			}
			if err := ValidateTemplate(c, node.ID, "system_prompt", config.SystemPrompt); err != nil {
				return err
			}
		case NodeTypeKnowledge:
			config, err := parseKnowledgeConfig(node)
			if err != nil {
				return err
			}
			if err := ValidateTemplate(c, node.ID, "query", config.Query); err != nil {
				return err
			}
		case NodeTypePlugin:
			config, err := parsePluginConfig(node)
			if err != nil {
				return err
			}
			if err := ValidateTemplate(c, node.ID, "params", config.Params); err != nil {
				return err
			}
		case NodeTypeHTTP:
			config, err := parseHTTPConfig(node)
			if err != nil {
				return err
			}
			if err := ValidateTemplate(c, node.ID, "url", config.URL); err != nil {
				return err
			}
			if err := ValidateTemplate(c, node.ID, "body", config.Body); err != nil {
				return err
			}
			for name, value := range config.Headers {
				if err := ValidateTemplate(c, node.ID, "headers."+name, value); err != nil {
					return err
				}
			}
		case NodeTypeCode:
			if _, err := parseCodeConfig(node); err != nil {
				return err
			}
		case NodeTypeVariableAssign:
			items, err := parseVariableAssignConfig(node)
			if err != nil {
				return err
			}
			for _, item := range items {
				if err := ValidateTemplate(c, node.ID, "assignment."+item.Name, item.Value); err != nil {
					return err
				}

			}
		case NodeTypeVariableAgg:
			groups, err := parseVariableAggConfig(node)
			if err != nil {
				return err
			}
			for _, group := range groups {
				for _, candidate := range group.Values {
					if err := ValidateTemplate(c, node.ID, "groups."+group.Key, candidate); err != nil {
						return err
					}
				}
			}
		}
	}
	return nil
}

type StartInputSpec struct {
	Name        string
	Type        string
	Required    bool
	Default     any
	Description string
}

func StartInputSpecs(graph *Graph) []StartInputSpec {
	if graph == nil {
		return nil
	}
	for _, node := range graph.Nodes {
		if node == nil || node.Type != NodeTypeStart {
			continue
		}
		declared := parseStartInputs(node.Config)
		out := make([]StartInputSpec, 0, len(declared))
		for _, input := range declared {
			out = append(out, StartInputSpec{
				Name:     input.Name,
				Type:     input.Type,
				Required: input.Required,
				Default:  input.Default,
			})
		}
		return out
	}
	return nil
}
