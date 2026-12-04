package executor

import (
	"sort"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/strs"
)

const maxDebugText = 8 << 10

var sensitiveHeaders = []string{
	"authorization", "proxy-authorization", "cookie", "set-cookie",
	"api-key", "x-api-key", "x-auth-token",
}

// redactHeaders 大小写不敏感匹配：config 里的 header 名是用户手写的，不是 http.Header 的规范形。
func redactHeaders(headers map[string]string) map[string]any {
	out := make(map[string]any, len(headers))
	for name, value := range headers {
		if isSensitiveHeader(name) {
			out[name] = "***"
			continue
		}
		out[name] = strs.Truncate(value, maxDebugText)
	}
	return out
}

func isSensitiveHeader(name string) bool {
	for _, item := range sensitiveHeaders {
		if strings.EqualFold(strings.TrimSpace(name), item) {
			return true
		}
	}
	return false
}

func sortedKeys(values map[string]any) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}
