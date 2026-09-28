package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
)

type CreatePluginParams struct {
	SpaceID     int64
	Name        string
	Description string
	IconURI     string
	Source      string
	Spec        string
}

type UpdatePluginMetaParams struct {
	PluginID    int64
	Name        *string
	Description *string
	IconURI     *string
}

type UpdatePluginAuthParams struct {
	PluginID int64
	Type     string
	APIKey   *string
}

type ReimportPluginParams struct {
	PluginID int64
	Spec     string
}

type DebugToolParams struct {
	PluginID int64
	ToolID   int64
	Input    string
}

type DebugToolResult struct {
	Status   int
	CostMS   int64
	Method   string
	URL      string
	Headers  map[string]string
	Body     string
	Response string
	Error    string
}
type PluginService interface {
	CreatePlugin(ctx context.Context, params CreatePluginParams, userID int64) (*entity.Plugin, error)
	GetPlugin(ctx context.Context, pluginID int64) (*entity.Plugin, error)
	GetPlugins(ctx context.Context, pluginIDs []int64) ([]*entity.Plugin, error)
	ListPlugins(ctx context.Context, spaceID int64) ([]*entity.Plugin, error)
	UpdatePluginMeta(ctx context.Context, params UpdatePluginMetaParams, userID int64) (*entity.Plugin, error)
	UpdatePluginAuth(ctx context.Context, params UpdatePluginAuthParams, userID int64) (*entity.Plugin, error)
	ReimportPlugin(ctx context.Context, params ReimportPluginParams, userID int64) (*entity.Plugin, error)
	DeletePlugin(ctx context.Context, pluginID, userID int64) error

	DebugTool(ctx context.Context, params DebugToolParams, userID int64) (*DebugToolResult, error)
}
