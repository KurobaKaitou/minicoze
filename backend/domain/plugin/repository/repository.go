package repository

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/plugin/internal/dal"
	"github.com/KurobaKaitou/minicoze/backend/pkg/secret"
	"gorm.io/gorm"
)

func NewPluginRepo(db *gorm.DB, encryptor secret.Encryptor) PluginRepository {
	return dal.NewPluginDAO(db, encryptor)
}

type PluginRepository interface {
	// Create 插件与工具同事务写入（工具要么全成要么全败）
	Create(ctx context.Context, pluginDO *entity.Plugin) error

	// GetByID 连工具一起取；不存在返回 (nil, error)
	GetByID(ctx context.Context, pluginID int64) (*entity.Plugin, error)

	// GetByIDs 批量取插件（各自连工具）；查不到的 id 直接不出现在结果里，不视为错误
	GetByIDs(ctx context.Context, pluginIDs []int64) ([]*entity.Plugin, error)

	// ListBySpace 连工具一起取（前端卡片要显示"N 个工具"），updated_at 倒序
	ListBySpace(ctx context.Context, spaceID int64) ([]*entity.Plugin, error)

	// UpdateMeta 只改 name / description / icon_uri
	UpdateMeta(ctx context.Context, pluginID int64, name, description, iconURI string) error

	// UpdateAuth 只改 auth 这一列
	UpdateAuth(ctx context.Context, pluginID int64, auth entity.PluginAuth) error

	// UpdateSpec 重新导入：更新 base_url/spec，并按 (sub_url, method)
	// upsert 工具、软删文档里已消失的工具（同事务）
	UpdateSpec(ctx context.Context, pluginID int64, baseURL, spec string, tools []*entity.Tool) error

	// Delete 软删插件及其全部工具（同事务）
	Delete(ctx context.Context, pluginID int64) error
}
