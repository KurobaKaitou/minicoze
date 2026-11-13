package catalog

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"strings"
	"sync"

	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/cloudwego/hertz/pkg/common/json"
)

//go:embed models.json
var raw []byte

type ModelEntry struct {
	Name             string `json:"name"`
	ToolCall         bool   `json:"tool_call"`
	StructuredOutput bool   `json:"structured_output"`
	Limit            struct {
		Context int64 `json:"context"`
		Output  int64 `json:"output"`
	} `json:"pagination"`
	Cost struct {
		Input     float64 `json:"input"`
		Output    float64 `json:"output"`
		Reasoning float64 `json:"reasoning"`
		CacheRead float64 `json:"cache_read"`
	} `json:"cost"`
}

type ProviderEntry struct {
	Api    string                `json:"api"`
	Models map[string]ModelEntry `json:"models"`
}

var (
	byURL     map[string]string
	providers map[string]ProviderEntry
)

var loadOnce = sync.OnceValue(func() error {
	if len(raw) == 0 {
		return errors.New("catalog: embedded models.json is empty (missing //go:embed?)")
	}
	var all map[string]ProviderEntry
	if err := json.Unmarshal(raw, &all); err != nil {
		return fmt.Errorf("catalog: parse embedded models.json: %w", err)
	}
	providers = all
	byURL = make(map[string]string, len(all))
	for k, v := range all {
		if v.Api != "" {
			byURL[normalize(v.Api)] = k
		}
	}
	return nil
})

func normalize(api string) string {
	return strings.TrimRight(strings.TrimSpace(api), "/")
}

func Lookup(baseURL, modelName string) ModelEntry {
	if err := loadOnce(); err != nil {
		logs.CtxErrorf(context.Background(), "[catalog] %v", err)
	}
	key, ok := byURL[normalize(baseURL)]
	if !ok {
		return ModelEntry{}
	}
	model, ok := providers[key].Models[modelName]
	if !ok {
		return ModelEntry{}
	}
	return model
}
