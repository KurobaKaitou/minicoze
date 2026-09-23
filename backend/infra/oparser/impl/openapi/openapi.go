package openapi

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"

	pluginEntity "github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
	"gopkg.in/yaml.v3"
)

const maxRefDepth = 8

var openAPIMethods = []string{"get", "post", "put", "patch", "delete", "head", "options"}

var supportedParamIn = map[string]bool{"path": true, "query": true, "header": true}

func New() oparser.OpenAPIParser {
	return &parser{}
}

type parser struct{}

func (p *parser) Parse(ctx context.Context, doc []byte) (*oparser.ParsedPlugin, error) {
	root, err := decodeDocument(doc)
	if err != nil {
		return nil, err
	}
	if _, ok := root["openapi"]; !ok {
		if _, isV2 := root["swagger"]; isV2 {
			return nil, fmt.Errorf("swagger 2.0 is not supported,convert it to openapi 3.x first")
		}
		return nil, fmt.Errorf(`not an openapi document: missing "openapi" field`)
	}
	parsed := &oparser.ParsedPlugin{}
	if info := object(root, "info"); info != nil {
		parsed.Title = str(info, "title")
		parsed.Description = str(info, "description")
	}
	if servers := array(root, "servers"); len(servers) > 0 {
		if first, ok := servers[0].(map[string]any); ok {
			parsed.BaseURL = strings.TrimRight(str(first, "url"), "/")
		}
	}
	paths := object(root, "paths")
	pathKeys := make([]string, 0, len(paths))
	for path := range paths {
		pathKeys = append(pathKeys, path)
	}
	sort.Strings(pathKeys)

	for _, path := range pathKeys {
		item, ok := paths[path].(map[string]any)
		if !ok {
			continue
		}
		item, err := resolveRef(root, item)
		if err != nil {
			return nil, err
		}
		for _, method := range openAPIMethods {
			rawOp, ok := item[method]
			if !ok {
				continue
			}
			op, ok := rawOp.(map[string]any)
			if !ok {
				continue
			}
			tool, err := buildTool(root, path, method, op)
			if err != nil {
				return nil, err
			}
			parsed.Tools = append(parsed.Tools, tool)
		}
	}
	if len(parsed.Tools) == 0 {
		return nil, fmt.Errorf(`no operation found under "paths"`)
	}
	return parsed, nil
}

func buildTool(root map[string]any, path string, method string, op map[string]any) (*pluginEntity.Tool, error) {
	name := str(op, "operationId")
	if name == "" {
		name = fallbackToolName(method, path)
	}
	tool := &pluginEntity.Tool{
		Name:        name,
		Description: firstNonEmpty(str(op, "description"), str(op, "summary")),
		Method:      method,
		SubURL:      normalizePathParams(path),
	}

	params, err := collectParameters(root, op)
	if err != nil {
		return nil, err
	}
	bodyType, bodyParams, err := collectRequestBody(root, op)
	if err != nil {
		return nil, err
	}
	tool.Schema = pluginEntity.ToolSchema{
		Parameters:      append(params, bodyParams...),
		RequestBodyType: bodyType,
	}
	return tool, nil
}

func fallbackToolName(method, path string) string {
	clean := strings.NewReplacer("/", "_", "{", "", "}", "", ":", "", "-", "_", ".", "_").Replace(path)
	clean = strings.Trim(clean, "_")
	if clean == "" {
		return method + "_root"
	}
	return method + "_" + clean
}

func collectParameters(root map[string]any, op map[string]any) ([]pluginEntity.ToolParameter, error) {
	raw := array(op, "parameters")
	out := make([]pluginEntity.ToolParameter, 0, len(raw))
	for _, item := range raw {
		node, ok := item.(map[string]any)
		if !ok {
			continue
		}
		node, err := resolveRef(root, node)
		if err != nil {
			return nil, err
		}
		in := str(node, "in")
		name := str(node, "name")
		if name == "" || !supportedParamIn[in] {
			continue
		}
		schema, err := resolveSchema(root, node["schema"])
		if err != nil {
			return nil, err
		}
		out = append(out, pluginEntity.ToolParameter{
			Name:        name,
			In:          in,
			Type:        schemaType(schema),
			Required:    in == "path" || boolValue(node, "required"),
			Description: str(schema, "description"),
		})
	}
	return out, nil
}

func collectRequestBody(root map[string]any, op map[string]any) (string, []pluginEntity.ToolParameter, error) {
	raw, ok := op["requestBody"]
	if !ok {
		return "", nil, nil
	}
	node, ok := raw.(map[string]any)
	if !ok {
		return "", nil, nil
	}
	node, err := resolveRef(root, node)
	if err != nil {
		return "", nil, err
	}

	content := object(node, "content")
	mediaName, mediaRaw := pickMedia(content)
	if mediaName == "" {
		return "", nil, nil
	}
	media, _ := mediaRaw.(map[string]any)
	bodyType := shortMediaType(mediaName)

	schema, err := resolveSchema(root, media["schema"])
	if err != nil {
		return "", nil, err
	}
	properties := object(schema, "properties")
	if len(properties) == 0 {
		return bodyType, nil, nil
	}
	requireSet := map[string]bool{}
	for _, item := range array(schema, "required") {
		if name, ok := item.(string); ok {
			requireSet[name] = true
		}
	}
	names := make([]string, 0, len(properties))
	for name := range properties {
		names = append(names, name)
	}
	sort.Strings(names)

	params := make([]pluginEntity.ToolParameter, 0, len(names))
	for _, name := range names {
		propSchema, err := resolveSchema(root, properties[name])
		if err != nil {
			return "", nil, err
		}
		params = append(params, pluginEntity.ToolParameter{
			Name:        name,
			In:          "body",
			Type:        schemaType(propSchema),
			Required:    requireSet[name],
			Description: str(propSchema, "description"),
		})
	}
	return bodyType, params, nil
}

func shortMediaType(media string) string {
	base := strings.ToLower(strings.TrimSpace(strings.SplitN(media, ";", 2)[0]))
	if base == "" {
		return ""
	}
	if base == "application/json" || strings.HasSuffix(base, "+json") {
		return "json"
	}
	return base
}

func schemaType(schema map[string]any) string {
	if schema == nil {
		return "string"
	}
	switch t := schema["type"].(type) {
	case string:
		if t != "" {
			return t
		}
	case []any:
		for _, item := range t {
			if s, ok := item.(string); ok && s != "null" {
				return s
			}
		}
	}
	return "string"
}
func pickMedia(content map[string]any) (string, any) {
	if media, ok := content["application/json"]; ok {
		return "application/json", media
	}
	names := make([]string, 0, len(content))
	for name := range content {
		names = append(names, name)
	}
	if len(names) == 0 {
		return "", nil
	}
	sort.Strings(names)
	return names[0], content[names[0]]
}

func object(m map[string]any, key string) map[string]any {
	if m == nil {
		return nil
	}
	out, _ := m[key].(map[string]any)
	return out
}

func decodeDocument(doc []byte) (map[string]any, error) {
	root := map[string]any{}
	if err := json.Unmarshal(doc, &root); err == nil && len(root) > 0 {
		return root, nil
	}
	if err := yaml.Unmarshal(doc, &root); err != nil {
		return nil, fmt.Errorf("spec is neither valid json nor valid yaml: %w", err)
	}
	if len(root) == 0 {
		return nil, fmt.Errorf("spec is empty")
	}
	return root, nil
}
func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

var colonParamPattern = regexp.MustCompile(`/:([A-Za-z0-9_]+)`)

func normalizePathParams(path string) string {
	return colonParamPattern.ReplaceAllString(path, `/{$1}`)
}

func resolveRef(root map[string]any, node map[string]any) (map[string]any, error) {
	return resolveRefDepth(root, node, 0)
}

func resolveRefDepth(root map[string]any, node map[string]any, depth int) (map[string]any, error) {
	if node == nil {
		return nil, nil
	}
	ref, _ := node["$ref"].(string)
	if ref == "" {
		return node, nil
	}
	if depth >= maxRefDepth {
		return nil, fmt.Errorf("$ref chain too deep at %s (cyclic reference?)", ref)
	}
	if !strings.HasPrefix(ref, "#/") {
		return nil, fmt.Errorf("external $ref is not supported: %s", ref)
	}
	var cur any = root
	for _, seg := range strings.Split(strings.TrimPrefix(ref, "#/"), "/") {
		seg = strings.ReplaceAll(strings.ReplaceAll(seg, "~1", "/"), "~0", "~")
		holder, ok := cur.(map[string]any)
		if !ok {
			return nil, fmt.Errorf("resolve $ref %s:%q is not an object", ref, seg)
		}
		next, ok := holder[seg]
		if !ok {
			return nil, fmt.Errorf("resolve $ref %s:%q not found", ref, seg)
		}
		cur = next
	}
	target, ok := cur.(map[string]any)
	if !ok {
		return nil, fmt.Errorf("resolve $ref %s: target is not an object", ref)
	}
	return resolveRefDepth(root, target, depth+1)
}

func resolveSchema(root map[string]any, raw any) (map[string]any, error) {
	node, ok := raw.(map[string]any)
	if !ok {
		return nil, nil
	}
	return resolveRef(root, node)
}

func str(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	out, _ := m[key].(string)
	return out
}

func boolValue(m map[string]any, key string) bool {
	if m == nil {
		return false
	}
	out, _ := m[key].(bool)
	return out
}

func array(m map[string]any, key string) []any {
	if m == nil {
		return nil
	}
	out, _ := m[key].([]any)
	return out
}
