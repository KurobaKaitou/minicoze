package dal

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/plugin/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/plugin/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/secret"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
)

func NewPluginDAO(db *gorm.DB, encryptor secret.Encryptor) *PluginDAO {
	return &PluginDAO{
		query:     query.Use(db),
		encryptor: encryptor,
	}

}

type PluginDAO struct {
	query     *query.Query
	encryptor secret.Encryptor
}

func (dao *PluginDAO) Create(ctx context.Context, pluginDO *entity.Plugin) error {
	pluginPO, err := dao.pluginDo2Po(pluginDO)
	if err != nil {
		return err
	}
	return dao.query.Transaction(func(tx *query.Query) error {
		if err = tx.PluginDraft.WithContext(ctx).Create(pluginPO); err != nil {
			return mapConstraintError(fmt.Errorf("create plugin: %w", err), pluginPO.Name)
		}
		pluginDO.ID = pluginPO.ID
		// 回填父插件 ID:解析器产出的工具只填了 name/description/method/sub_url/schema,
		// PluginID 必须在这里补上 —— 漏了会让工具以 plugin_id=0 落库成为孤儿行,
		// 列表与详情按 plugin_id 关联时都查不到它(前端「N 个工具」会恒为 0)
		for _, toolDO := range pluginDO.Tool {
			toolDO.PluginID = pluginDO.ID
		}
		toolPOs := slices.Transform(pluginDO.Tool, toolDo2Po)
		if len(toolPOs) > 0 {
			if err = tx.PluginTool.WithContext(ctx).Create(toolPOs...); err != nil {
				return mapConstraintError(fmt.Errorf("create plugin tools: %w", err), pluginPO.Name)
			}
			for i := range toolPOs {
				pluginDO.Tool[i].ID = toolPOs[i].ID
				pluginDO.Tool[i].PluginID = toolPOs[i].PluginID
			}
		}
		return nil
	})
}

func (dao *PluginDAO) GetByID(ctx context.Context, pluginID int64) (*entity.Plugin, error) {
	pluginPO, err := dao.query.PluginDraft.WithContext(ctx).Where(dao.query.PluginDraft.ID.Eq(pluginID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errorx.New(errno.ErrPluginNotFoundCode)
	}
	if err != nil {
		return nil, fmt.Errorf("get plugin: %w", err)
	}
	toolPOs, err := dao.query.PluginTool.WithContext(ctx).
		Where(dao.query.PluginTool.PluginID.Eq(pluginID)).
		Order(dao.query.PluginTool.ID.Asc()).Find()
	if err != nil {
		return nil, fmt.Errorf("get plugin tools: %w", err)
	}
	return dao.pluginPo2Do(pluginPO, toolPOs)
}

func (dao *PluginDAO) GetByIDs(ctx context.Context, pluginIDs []int64) ([]*entity.Plugin, error) {
	pluginPOs, err := dao.query.PluginDraft.WithContext(ctx).Where(dao.query.PluginDraft.ID.In(pluginIDs...)).Find()
	if err != nil {
		return nil, err
	}
	toolPOs, err := dao.query.PluginTool.WithContext(ctx).
		Where(dao.query.PluginTool.PluginID.In(pluginIDs...)).
		Order(dao.query.PluginTool.ID.Asc()).Find()
	if err != nil {
		return nil, fmt.Errorf("get plugin tools: %w", err)
	}
	pluginToolMaps := slices.GroupBy(toolPOs, func(toolPO *model.PluginTool) (int64, *model.PluginTool) {
		return toolPO.PluginID, toolPO
	})
	return slices.TransformWithErrorCheck(pluginPOs, func(pluginPO *model.PluginDraft) (*entity.Plugin, error) {
		return dao.pluginPo2Do(pluginPO, pluginToolMaps[pluginPO.ID])
	})
}

func (dao *PluginDAO) ListBySpace(ctx context.Context, spaceID int64) ([]*entity.Plugin, error) {
	pluginPOs, err := dao.query.PluginDraft.WithContext(ctx).
		Where(dao.query.PluginDraft.SpaceID.Eq(spaceID)).
		Order(dao.query.PluginDraft.UpdatedAt.Desc()).Find()
	if err != nil {
		return nil, fmt.Errorf("get plugins: %w", err)
	}
	pluginPOIds := slices.Transform(pluginPOs, func(pluginPO *model.PluginDraft) int64 {
		return pluginPO.ID
	})
	toolPOs, err := dao.query.PluginTool.WithContext(ctx).
		Where(dao.query.PluginTool.PluginID.In(pluginPOIds...)).
		Order(dao.query.PluginTool.ID.Asc()).Find()

	if err != nil {
		return nil, fmt.Errorf("list plugin tools: %w", err)
	}
	pluginToolMaps := slices.GroupBy(toolPOs, func(toolPO *model.PluginTool) (int64, *model.PluginTool) {
		return toolPO.PluginID, toolPO
	})

	pluginDOs := make([]*entity.Plugin, 0, len(pluginPOs))

	for _, pluginPO := range pluginPOs {
		pluginDO, err := dao.pluginPo2Do(pluginPO, pluginToolMaps[pluginPO.ID])
		if err != nil {
			return nil, fmt.Errorf("get plugin do: %w", err)
		}
		pluginDOs = append(pluginDOs, pluginDO)
	}
	return pluginDOs, nil
}

func (dao *PluginDAO) UpdateMeta(ctx context.Context, pluginID int64, name, description, iconURI string) error {
	q := dao.query.PluginDraft
	_, err := q.WithContext(ctx).
		Where(q.ID.Eq(pluginID)).
		Select(
			q.Name,
			q.Description,
			q.IconURI,
			q.UpdatedAt,
		).Updates(&model.PluginDraft{
		Name:        name,
		Description: description,
		IconURI:     iconURI,
		UpdatedAt:   time.Now().UnixMilli(),
	})
	if err != nil {
		return mapConstraintError(fmt.Errorf("update plugin meta: %w", err), name)
	}
	return nil
}

func (dao *PluginDAO) UpdateAuth(ctx context.Context, pluginID int64, authDO entity.PluginAuth) error {
	authPO, err := dao.encryptAuth(authDO)
	if err != nil {
		return err
	}
	_, err = dao.query.PluginDraft.WithContext(ctx).
		Where(dao.query.PluginDraft.ID.Eq(pluginID)).
		Select(
			dao.query.PluginDraft.Auth,
			dao.query.PluginDraft.UpdatedAt,
		).Updates(&model.PluginDraft{
		Auth:      authPO,
		UpdatedAt: time.Now().UnixMilli(),
	})
	if err != nil {
		return fmt.Errorf("update plugin auth: %w", err)
	}
	return nil
}

func (dao *PluginDAO) UpdateSpec(ctx context.Context, pluginID int64, baseURL, spec string, tools []*entity.Tool) error {
	return dao.query.Transaction(func(tx *query.Query) error {
		_, err := tx.PluginDraft.WithContext(ctx).Where(tx.PluginDraft.ID.Eq(pluginID)).
			Select(tx.PluginDraft.BaseURL, tx.PluginDraft.Spec, tx.PluginDraft.UpdatedAt).
			Updates(&model.PluginDraft{
				BaseURL:   baseURL,
				Spec:      spec,
				UpdatedAt: time.Now().UnixMilli(),
			})
		if err != nil {
			return fmt.Errorf("update plugin spec: %w", err)
		}
		existToolPOs, err := tx.PluginTool.Where(tx.PluginTool.PluginID.Eq(pluginID)).Find()
		if err != nil {
			return fmt.Errorf("load exist tools: %w", err)
		}
		existToolMaps := make(map[string]*model.PluginTool, len(existToolPOs))
		for _, toolPO := range existToolPOs {
			existToolMaps[toolKey(toolPO.SubURL, toolPO.Method)] = toolPO
		}
		keptIDs := make([]int64, 0, len(tools))
		for _, toolDO := range tools {
			if toolPO, ok := existToolMaps[toolKey(toolDO.SubURL, toolDO.Method)]; ok {
				schema := toolDO.Schema
				if _, err := tx.PluginTool.WithContext(ctx).
					Where(tx.PluginTool.ID.Eq(toolPO.ID)).
					Select(
						tx.PluginTool.Name,
						tx.PluginTool.Description,
						tx.PluginTool.Schema,
						tx.PluginTool.UpdatedAt,
					).
					Updates(&model.PluginTool{
						Name:        toolDO.Name,
						Description: toolDO.Description,
						Schema:      &schema,
						UpdatedAt:   time.Now().UnixMilli(),
					}); err != nil {
					return mapConstraintError(fmt.Errorf("update plugin tool %s: %w", toolDO.Name, err), "")
				}
				toolDO.ID = toolPO.ID
				keptIDs = append(keptIDs, toolPO.ID)
				continue
			}
			// 同 Create:新建的工具必须带上父插件 ID,否则会以 plugin_id=0 成为孤儿行
			toolDO.PluginID = pluginID
			toolPO := toolDo2Po(toolDO)
			if err := tx.PluginTool.WithContext(ctx).Create(toolPO); err != nil {
				return mapConstraintError(fmt.Errorf("create plugin tool %s: %w", toolDO.Name, err), "")
			}
			toolDO.ID = toolPO.ID
			keptIDs = append(keptIDs, toolPO.ID)
		}
		dropQuery := tx.PluginTool.WithContext(ctx).Where(tx.PluginTool.PluginID.Eq(pluginID))
		if len(keptIDs) > 0 {
			dropQuery = dropQuery.Where(tx.PluginTool.ID.NotIn(keptIDs...))
		}
		if _, err := dropQuery.Updates(map[string]interface{}{
			"deleted_at": time.Now().UnixMilli(),
		}); err != nil {
			return fmt.Errorf("soft delete removed tools: %w", err)
		}
		return nil
	})
}

func (dao *PluginDAO) Delete(ctx context.Context, pluginID int64) error {
	return dao.query.Transaction(func(tx *query.Query) error {
		if _, err := tx.PluginTool.WithContext(ctx).Where(tx.PluginTool.PluginID.Eq(pluginID)).Updates(map[string]interface{}{
			"deleted_at": time.Now().UnixMilli(),
		}); err != nil {
			return fmt.Errorf("delete plugin tool %d: %w", pluginID, err)
		}
		if _, err := tx.PluginDraft.WithContext(ctx).Where(tx.PluginDraft.ID.Eq(pluginID)).Updates(map[string]interface{}{
			"deleted_at": time.Now().UnixMilli(),
		}); err != nil {
			return fmt.Errorf("delete plugin %d: %w", pluginID, err)
		}
		return nil
	})
}

func (dao *PluginDAO) encryptAuth(authDO entity.PluginAuth) (*entity.PluginAuth, error) {
	authPO := authDO
	if authDO.Type != entity.AuthTypeAPIKey || authDO.APIKey == "" {
		return &authPO, nil
	}
	enc, err := dao.encryptor.Encrypt(authDO.APIKey)
	if err != nil {
		return nil, fmt.Errorf("encrypt api key: %w", err)
	}
	authPO.APIKey = enc
	return &authPO, nil
}

func (dao *PluginDAO) decryptAuth(authPO *entity.PluginAuth) (entity.PluginAuth, error) {
	if authPO == nil {
		return entity.PluginAuth{
			Type: entity.AuthTypeNone,
		}, nil
	}
	authDO := *authPO
	if authDO.Type != entity.AuthTypeAPIKey || authDO.APIKey == "" {
		return authDO, nil
	}
	plain, err := dao.encryptor.Decrypt(authDO.APIKey)
	if err != nil {
		authDO.APIKey = ""
		return authDO, fmt.Errorf("decrypt plugin api key: %w", err)
	}
	authDO.APIKey = plain
	return authDO, nil
}

func (dao *PluginDAO) pluginDo2Po(pluginDO *entity.Plugin) (*model.PluginDraft, error) {
	encryptedAuth, err := dao.encryptAuth(pluginDO.Auth)
	if err != nil {
		return nil, err
	}
	return &model.PluginDraft{
		ID:          pluginDO.ID,
		SpaceID:     pluginDO.SpaceID,
		CreatorID:   pluginDO.CreatorID,
		Name:        pluginDO.Name,
		Description: pluginDO.Description,
		IconURI:     pluginDO.IconURI,
		Source:      pluginDO.Source,
		BaseURL:     pluginDO.BaseURL,
		Spec:        pluginDO.Spec,
		Auth:        encryptedAuth,
	}, nil
}

func (dao *PluginDAO) pluginPo2Do(pluginPO *model.PluginDraft, toolPOs []*model.PluginTool) (*entity.Plugin, error) {
	auth, err := dao.decryptAuth(pluginPO.Auth)
	if err != nil {
		return nil, err
	}
	return &entity.Plugin{
		ID:          pluginPO.ID,
		SpaceID:     pluginPO.SpaceID,
		CreatorID:   pluginPO.CreatorID,
		Name:        pluginPO.Name,
		Description: pluginPO.Description,
		IconURI:     pluginPO.IconURI,
		Source:      pluginPO.Source,
		BaseURL:     pluginPO.BaseURL,
		Spec:        pluginPO.Spec,
		Auth:        auth,
		CreatedAt:   pluginPO.CreatedAt,
		UpdatedAt:   pluginPO.UpdatedAt,

		Tool: slices.Transform(toolPOs, toolPo2Do),
	}, nil
}

func toolKey(subURL, method string) string {
	return subURL + "|" + method

}

func toolPo2Do(toolPO *model.PluginTool) *entity.Tool {
	toolDO := &entity.Tool{
		ID:          toolPO.ID,
		PluginID:    toolPO.PluginID,
		Name:        toolPO.Name,
		Description: toolPO.Description,
		Method:      toolPO.Method,
		SubURL:      toolPO.SubURL,
		CreatedAt:   toolPO.CreatedAt,
		UpdatedAt:   toolPO.UpdatedAt,
	}
	if toolPO.Schema != nil {
		toolDO.Schema = *toolPO.Schema
	}
	toolDO.Params = paramsSummary(toolDO.Schema)
	return toolDO
}

func toolDo2Po(toolDO *entity.Tool) *model.PluginTool {
	return &model.PluginTool{
		ID:          toolDO.ID,
		PluginID:    toolDO.PluginID,
		Name:        toolDO.Name,
		Description: toolDO.Description,
		Method:      toolDO.Method,
		SubURL:      toolDO.SubURL,
		Schema:      &toolDO.Schema,
	}
}

// paramsSummary 生成展示用摘要，如 "city:string, count?:integer"。
// 与 entity.Tool.Schema 是「一份数据两种呈现」，不落库。
func paramsSummary(schema entity.ToolSchema) string {
	if len(schema.Parameters) == 0 {
		if schema.RequestBodyType != "" {
			return "body:" + schema.RequestBodyType
		}
		return ""
	}
	parts := make([]string, 0, len(schema.Parameters))
	for _, param := range schema.Parameters {
		part := param.Name
		if !param.Required {
			part += "?"
		}
		parts = append(parts, part+":"+param.Type)
	}
	return strings.Join(parts, ", ")
}

func mapConstraintError(err error, pluginName string) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		return err
	}
	switch pgErr.ConstraintName {
	case "uniq_plugin_draft_space_name":
		return errorx.New(errno.ErrPluginDuplicateNameCode, errorx.KV("name", pluginName))
	case "uniq_plugin_tool_name":
		return errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "工具名在该插件内重复"))
	case "uniq_plugin_tool_endpoint":
		return errorx.New(errno.ErrPluginInvalidParamCode, errorx.KV("msg", "该插件内存在相同 method + sub_url 的工具"))
	default:
		return err
	}
}
