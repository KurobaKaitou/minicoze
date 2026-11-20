package executor

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/pkg/conv"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/strs"
)

const (
	defaultHTTPTimeoutMS = 15000
	maxHTTPTimeoutMS     = 60000
	maxHTTPResponseBytes = 256 << 10 // 256KB：响应体超过就截断，避免把大文件塞进 state
)

var httpMethods = map[string]bool{
	http.MethodGet:    true,
	http.MethodPost:   true,
	http.MethodPut:    true,
	http.MethodPatch:  true,
	http.MethodDelete: true,
}

var httpClient = &http.Client{}

type httpConfig struct {
	Method    string
	URL       string
	Headers   map[string]string
	Body      string
	TimeoutMS int
}

func parseHTTPConfig(node *Node) (*httpConfig, error) {
	config := configMap(node.Config)
	out := &httpConfig{
		Method:    strings.ToUpper(configString(config, "method")),
		URL:       configString(config, "url"),
		Body:      strings.TrimSpace(configString(config, "body")),
		TimeoutMS: defaultHTTPTimeoutMS,
	}
	if out.Method == "" {
		out.Method = http.MethodGet
	}
	if !httpMethods[out.Method] {
		return nil, configError(node.ID, "http node method %s is not supported (GET/POST/PUT/PATCH/DELETE)", out.Method)
	}
	if out.URL == "" {
		return nil, configError(node.ID, "http node url is empty")
	}
	if value, ok := conv.ToInt64(config["timeout_ms"]); ok {
		if value <= 0 || value > maxHTTPTimeoutMS {
			return nil, configError(node.ID, "http node timeout_ms must be between 1 and %d", maxHTTPTimeoutMS)
		}
		out.TimeoutMS = int(value)
	}
	headers, err := parseHTTPHeaders(node, config["headers"])
	if err != nil {
		return nil, err
	}
	out.Headers = headers
	return out, nil
}

func parseHTTPHeaders(node *Node, raw any) (map[string]string, error) {
	switch value := raw.(type) {
	case nil:
		return nil, nil
	case map[string]any:
		keys := make([]string, 0, len(value))
		for key := range value {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		out := make(map[string]string, len(value))
		for _, key := range keys {
			name := strings.TrimSpace(key)
			if name == "" {
				return nil, configError(node.ID, "http node header name is empty")
			}
			out[name] = configString(value, key)
		}
		return out, nil
	default:
		return nil, configError(node.ID, "http node headers must be an object")
	}
}

func httpNodeExecute(node *Node, graph *Graph) (nodeExecute, error) {
	config, err := parseHTTPConfig(node)
	if err != nil {
		return nil, err
	}
	return func(ctx context.Context, state map[string]any) (map[string]any, nodeMeta, error) {
		var warnings []string
		rawURL, urlWarnings := ResolveTemplate(graph, node.ID, config.URL, state)
		warnings = append(warnings, urlWarnings...)
		body, bodyWarnings := ResolveTemplate(graph, node.ID, config.Body, state)
		warnings = append(warnings, bodyWarnings...)
		headers := make(map[string]string, len(config.Headers))
		for name, value := range config.Headers {
			resolved, headerWarnings := ResolveTemplate(graph, node.ID, value, state)
			warnings = append(warnings, headerWarnings...)
			headers[name] = resolved
		}
		if body != "" && headers["Content-Type"] == "" {
			headers["Content-Type"] = "application/json"
		}
		input := map[string]any{
			"method":  config.Method,
			"url":     strings.TrimSpace(rawURL),
			"body":    strs.Truncate(body, maxDebugText),
			"headers": redactHeaders(headers),
		}
		target, err := url.Parse(strings.TrimSpace(rawURL))
		if err != nil {
			return state, nodeMeta{
				Input: input,
			}, runtimeError(node.ID, "parse url "+rawURL, err)
		}
		if target.Scheme != "http" && target.Scheme != "https" {
			return state, nodeMeta{
				Input: input,
			}, runtimeError(node.ID, "call "+rawURL, fmt.Errorf("url scheme must be http or https"))
		}
		if target.Host == "" {
			return state, nodeMeta{Input: input}, runtimeError(node.ID, "call "+rawURL, fmt.Errorf("url host is empty"))
		}

		started := time.Now()
		timeout := time.Duration(config.TimeoutMS) * time.Millisecond
		reqCtx, cancel := context.WithTimeout(ctx, timeout)
		defer cancel()

		var reader io.Reader
		if body != "" {
			reader = strings.NewReader(body)
		}
		request, err := http.NewRequestWithContext(reqCtx, config.Method, target.String(), reader)
		if err != nil {
			return state, nodeMeta{Input: input}, runtimeError(node.ID, "build request", err)
		}
		for name, value := range headers {
			request.Header.Set(name, value)
		}

		resp, err := httpClient.Do(request)
		if err != nil {
			return state, nodeMeta{Input: input}, runtimeError(node.ID, config.Method+" "+target.String(), err)
		}
		defer func() { _ = resp.Body.Close() }()

		raw, readErr := io.ReadAll(io.LimitReader(resp.Body, maxHTTPResponseBytes))
		costMS := time.Since(started).Milliseconds()
		if readErr != nil {
			return state, nodeMeta{Input: input}, runtimeError(node.ID, "read response body", readErr)
		}
		contentType := resp.Header.Get("Content-Type")
		if resp.StatusCode >= http.StatusBadRequest {
			return state, nodeMeta{Input: input}, runtimeError(node.ID, config.Method+" "+target.String(),
				fmt.Errorf("http %d: %s", resp.StatusCode, truncateForError(string(raw))))
		}

		out := map[string]any{
			"status":       resp.StatusCode,
			"body":         decodeHTTPBody(raw, contentType),
			"content_type": contentType,
			"cost_ms":      costMS,
		}
		mergeWarnings(out, warnings)
		setNodeOutput(state, node.ID, out)
		return state, nodeMeta{Input: input}, nil
	}, nil
}

// decodeHTTPBody JSON 能解析就交给下游当对象用，否则按原文返回。
func decodeHTTPBody(raw []byte, contentType string) any {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return ""
	}
	if mediaType, _, err := mime.ParseMediaType(contentType); err == nil && strings.Contains(mediaType, "json") {
		var decoded any
		if err := json.Unmarshal(trimmed, &decoded); err == nil {
			return decoded
		}
		return string(trimmed)
	}
	var decoded any
	if err := json.Unmarshal(trimmed, &decoded); err == nil {
		return decoded
	}
	return string(trimmed)
}

func truncateForError(text string) string {
	const limit = 512
	trimmed := strings.TrimSpace(text)
	if len(trimmed) <= limit {
		return trimmed
	}
	return trimmed[:limit] + "..."
}
