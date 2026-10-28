package oparser

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"syscall"
	"time"

	pluginEntity "github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
)

const (
	defaultTimeout   = 30 * time.Second
	maxResponseBytes = 1 << 20
	maxRedirects     = 3
)

func NewExecutor() Executor {
	dialer := &net.Dialer{
		Timeout:   10 * time.Second,
		KeepAlive: 30 * time.Second,

		Control: func(network, address string, _ syscall.RawConn) error {
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return err
			}
			ip := net.ParseIP(host)
			if ip == nil {
				return fmt.Errorf("tool call: cannot parse target ip %s", host)
			}
			if allowPrivateTarget() || !isBlockedIP(ip) {
				return nil
			}
			return fmt.Errorf("tool call refused: %s is a private/loopback address", ip)
		},
	}
	transport := &http.Transport{
		DialContext:           dialer.DialContext,
		TLSHandshakeTimeout:   10 * time.Second,
		ResponseHeaderTimeout: 25 * time.Second,
		MaxIdleConns:          32,
		IdleConnTimeout:       60 * time.Second,
	}
	return &executor{
		client: &http.Client{
			Timeout:   defaultTimeout,
			Transport: transport,
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				if len(via) >= maxRedirects {
					return fmt.Errorf("tool call: too many redirects (>%d)", maxRedirects)
				}
				if req.URL.Scheme != via[0].URL.Scheme || req.URL.Host != via[0].URL.Host {
					return fmt.Errorf("tool call: cross-host redirect refused (%s -> %s)", via[0].URL.Host, req.URL.Host)
				}
				return nil
			},
		},
	}
}

type Result struct {
	Status    int
	CostMS    int64
	ReqMethod string
	ReqURL    string
	ReqHeader map[string]string
	ReqBody   string
	RespBody  string
	ErrMsg    string
}

type Executor interface {
	Do(ctx context.Context, pluginDO *pluginEntity.Plugin, toolDO *pluginEntity.Tool, input string) (*Result, error)
}

type executor struct {
	client *http.Client
}

func (e *executor) Do(ctx context.Context, pluginDO *pluginEntity.Plugin, toolDO *pluginEntity.Tool, input string) (*Result, error) {
	req, reqBody, err := BuildRequest(ctx, pluginDO, toolDO, input)
	if err != nil {
		return nil, err
	}
	res := &Result{
		ReqMethod: req.Method,
		ReqURL:    req.URL.String(),
		ReqHeader: flattenHeader(req.Header),
		ReqBody:   reqBody,
	}
	start := time.Now()
	resp, err := e.client.Do(req)
	if err != nil {
		res.ErrMsg = err.Error()
		return res, nil
	}
	defer resp.Body.Close()

	res.Status = resp.StatusCode
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	res.CostMS = time.Since(start).Milliseconds()
	if err != nil {
		res.ErrMsg = "read response: " + err.Error()
		return res, nil
	}
	res.RespBody = string(body)
	return res, nil
}

func BuildRequest(ctx context.Context, pluginDO *pluginEntity.Plugin, toolDO *pluginEntity.Tool, input string) (*http.Request, string, error) {
	if pluginDO == nil || toolDO == nil {
		return nil, "", fmt.Errorf("plugin or tool is empty")
	}
	baseURL := strings.TrimRight(pluginDO.BaseURL, "/")
	if baseURL == "" {
		return nil, "", fmt.Errorf("plugin base url is empty,re-import the spec first")
	}
	args := map[string]any{}
	if trimmed := strings.TrimSpace(input); trimmed != "" {
		if err := json.Unmarshal([]byte(trimmed), &args); err != nil {
			return nil, "", fmt.Errorf("input is not a json object: %w", err)
		}
	}
	subURL := toolDO.SubURL
	query := url.Values{}
	header := map[string]string{}
	bodyFields := map[string]any{}

	for _, parameter := range toolDO.Schema.Parameters {
		value, ok := args[parameter.Name]
		if !ok || value == nil {
			if parameter.Required {
				return nil, "", fmt.Errorf("missing required parameter: %s", parameter.Name)
			}
			continue
		}
		switch parameter.In {
		case "path":
			placeholder := "{" + parameter.Name + "}"
			if !strings.Contains(subURL, placeholder) {
				return nil, "", fmt.Errorf("path parameter %s not found in sub_url", parameter.Name)
			}
			subURL = strings.ReplaceAll(subURL, placeholder, url.PathEscape(scalar(value)))
		case "header":
			header[parameter.Name] = scalar(value)
		case "body":
			bodyFields[parameter.Name] = value
		default:
			query.Set(parameter.Name, scalar(value))
		}
	}
	if pluginDO.Auth.Type == pluginEntity.AuthTypeAPIKey && pluginDO.Auth.APIKey != "" {
		header["Authorization"] = fmt.Sprintf("Bearer %s", pluginDO.Auth.APIKey)
	}
	if encoded := query.Encode(); encoded != "" {
		separator := "?"
		if strings.Contains(subURL, separator) {
			separator = "&"
		}
		subURL += separator + encoded
	}
	fullURL := fmt.Sprintf("%s/%s", baseURL, strings.TrimLeft(subURL, "/"))

	var bodyBytes []byte
	var err error
	switch {
	case len(bodyFields) > 0:
		bodyBytes, err = json.Marshal(bodyFields)
		if err != nil {
			return nil, "", fmt.Errorf("encode body: %w", err)
		}
		header["Content-Type"] = "application/json"
	case toolDO.Schema.RequestBodyType != "":
		bodyBytes = []byte(input)
		header["Content-Type"] = "application/json"
	}
	var bodyReader io.Reader
	if len(bodyBytes) > 0 {
		bodyReader = bytes.NewReader(bodyBytes)
	}
	method := strings.ToUpper(strings.TrimSpace(toolDO.Method))
	if method == "" {
		method = http.MethodGet
	}
	req, err := http.NewRequestWithContext(ctx, method, fullURL, bodyReader)
	if err != nil {
		return nil, "", fmt.Errorf("build request: %w", err)
	}
	for k, v := range header {
		req.Header.Set(k, v)
	}
	return req, string(bodyBytes), nil
}

func scalar(value any) string {
	switch t := value.(type) {
	case string:
		return t
	case bool:
		return strconv.FormatBool(t)
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64)
	case []any:
		parts := make([]string, 0, len(t))
		for _, item := range t {
			parts = append(parts, scalar(item))
		}
		return strings.Join(parts, ",")
	default:
		b, _ := json.Marshal(t)
		return string(b)
	}
}

func flattenHeader(headers http.Header) map[string]string {
	out := make(map[string]string, len(headers))
	for k, v := range headers {
		if strings.EqualFold(k, "Authorization") {
			out[k] = "Bearer ***"
			continue
		}
		out[k] = strings.Join(v, ",")
	}
	return out
}

func allowPrivateTarget() bool {
	v := strings.TrimSpace(os.Getenv("MINICOZE_TOOL_ALLOW_PRIVATE"))
	if v == "" {
		return false
	}
	ok, err := strconv.ParseBool(v)
	return err == nil && ok
}

func isBlockedIP(ip net.IP) bool {
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsUnspecified() ||
		ip.IsMulticast() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() {
		return true
	}

	if ip4 := ip.To4(); ip4 != nil {
		if ip4[0] == 169 && ip4[1] == 254 {
			return true
		}
		if ip4[0] == 100 && ip4[1] >= 64 && ip4[2] <= 127 {
			return true
		}
	}
	return false
}
