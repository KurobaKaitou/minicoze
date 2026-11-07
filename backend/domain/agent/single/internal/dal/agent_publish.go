package dal

import (
	"context"
	"errors"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"gorm.io/gorm"
)

func NewAgentPublishDAO(db *gorm.DB) *AgentPublishDAO {
	return &AgentPublishDAO{
		query: query.Use(db),
	}
}

type AgentPublishDAO struct {
	query *query.Query
}

func (dao *AgentPublishDAO) GetVersionByID(ctx context.Context, versionID int64) (*entity.AgentDraft, bool, error) {
	versionPO, err := dao.query.SingleAgentVersion.WithContext(ctx).Where(dao.query.SingleAgentVersion.ID.Eq(versionID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, fmt.Errorf("get agent version: %w", err)
	}
	return versionPo2DraftDo(versionPO), true, nil
}

func (dao *AgentPublishDAO) ListVersions(ctx context.Context, agentID int64) ([]*entity.AgentVersionInfo, error) {
	v := dao.query.SingleAgentVersion
	versionPOs, err := v.WithContext(ctx).Where(v.AgentID.Eq(agentID)).Order(v.ID.Desc()).Find()
	if err != nil {
		return nil, fmt.Errorf("list agent version: %w", err)
	}
	versionDOs := slices.Transform(versionPOs, func(versionPO *model.SingleAgentVersion) *entity.AgentVersionInfo {
		return &entity.AgentVersionInfo{
			VersionID:   versionPO.ID,
			AgentID:     versionPO.AgentID,
			Version:     versionPO.Version,
			Name:        versionPO.Name,
			VersionDesc: versionPO.VersionDesc,
			CreatedAt:   versionPO.CreatedAt,
		}
	})
	return versionDOs, nil
}

func (dao *AgentPublishDAO) GetVersionInfoByID(ctx context.Context, versionID int64) (*entity.AgentVersionInfo, bool, error) {
	v := dao.query.SingleAgentVersion
	versionPO, err := v.WithContext(ctx).Where(v.ID.Eq(versionID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, fmt.Errorf("get agent version info: %w", err)
	}
	return &entity.AgentVersionInfo{
		VersionID:   versionPO.ID,
		AgentID:     versionPO.AgentID,
		Version:     versionPO.Version,
		Name:        versionPO.Name,
		VersionDesc: versionPO.VersionDesc,
		CreatedAt:   versionPO.CreatedAt,
	}, true, nil
}

func (dao *AgentPublishDAO) GetVersion(ctx context.Context, agentID int64, version string) (*entity.AgentDraft, bool, error) {
	draftVersionPO, err := dao.query.SingleAgentVersion.WithContext(ctx).Where(
		dao.query.SingleAgentVersion.AgentID.Eq(agentID),
		dao.query.SingleAgentVersion.Version.Eq(version),
	).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, fmt.Errorf("get agent version: %w", err)
	}
	return versionPo2DraftDo(draftVersionPO), true, nil
}

func (dao *AgentPublishDAO) GetLatestOnlineVersion(ctx context.Context, agentID int64) (string, bool, error) {
	po, err := dao.query.SingleAgentPublish.WithContext(ctx).
		Where(dao.query.SingleAgentPublish.AgentID.Eq(agentID), dao.query.SingleAgentPublish.Status.Eq(int16(entity.OnlineStatus))).
		Order(dao.query.SingleAgentPublish.PublishedAt.Desc()).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "", false, nil
	}
	if err != nil {
		return "", false, fmt.Errorf("get latest online version: %w", err)
	}
	return po.Version, true, nil
}

func (dao *AgentPublishDAO) ListHistory(ctx context.Context, agentID int64) ([]*entity.AgentPublish, error) {
	publishPOs, err := dao.query.SingleAgentPublish.WithContext(ctx).
		Where(dao.query.SingleAgentPublish.AgentID.Eq(agentID)).
		Order(dao.query.SingleAgentPublish.PublishedAt.Desc()).Find()
	if err != nil {
		return nil, err
	}
	return slices.Transform(publishPOs, publishPo2Do), nil
}

func (dao *AgentPublishDAO) Publish(ctx context.Context, agentPublishDO *entity.AgentPublish, version string) error {
	draftDO, err := dao.query.SingleAgentDraft.WithContext(ctx).Where(dao.query.SingleAgentDraft.AgentID.Eq(agentPublishDO.AgentID)).First()
	if err != nil {
		return fmt.Errorf("get agent draft: %w", err)
	}
	return dao.query.Transaction(func(tx *query.Query) error {
		if err != nil {
			return err
		}
		agentPublishDO.Version = version
		publishPO := publishDo2Po(agentPublishDO)
		if err := tx.SingleAgentPublish.WithContext(ctx).Create(publishPO); err != nil {
			return fmt.Errorf("create agent publish err: %w", err)
		}
		if err = tx.SingleAgentVersion.WithContext(ctx).Create(&model.SingleAgentVersion{
			AgentID:        draftDO.AgentID,
			SpaceID:        draftDO.SpaceID,
			Version:        version,
			Name:           draftDO.Name,
			Description:    draftDO.Description,
			IconURI:        draftDO.IconURI,
			ModelInfo:      draftDO.ModelInfo,
			Prompt:         draftDO.Prompt,
			OnboardingInfo: draftDO.OnboardingInfo,
			Plugin:         draftDO.Plugin,
			Knowledge:      draftDO.Knowledge,
			Workflow:       draftDO.Workflow,
			DatabaseConfig: draftDO.DatabaseConfig,
			BotMode:        draftDO.BotMode,
			CreatorID:      publishPO.CreatorID,
			VersionDesc:    publishPO.VersionDesc,
		}); err != nil {
			return fmt.Errorf("create agent version: %w", err)
		}
		return nil
	})
}

func publishDo2Po(publishDO *entity.AgentPublish) *model.SingleAgentPublish {
	ptrs := make([]*string, 0, len(publishDO.Connectors))
	for i := range publishDO.Connectors {
		ptrs = append(ptrs, &publishDO.Connectors[i]) // 注意取地址要用下标，不能取 range 变量
	}
	return &model.SingleAgentPublish{
		AgentID:     publishDO.AgentID,
		SpaceID:     publishDO.SpaceID,
		Version:     publishDO.Version,
		Connectors:  ptrs,
		VersionDesc: publishDO.VersionDesc,
		Status:      int16(publishDO.Status),
		CreatorID:   publishDO.CreatorID,
		PublishedAt: publishDO.PublishedAt,
	}
}

func publishPo2Do(publishPO *model.SingleAgentPublish) *entity.AgentPublish {
	Connectors := make([]string, 0, len(publishPO.Connectors))
	for i := range publishPO.Connectors {
		if publishPO.Connectors[i] == nil {
			continue
		}
		Connectors = append(Connectors, *publishPO.Connectors[i])
	}
	return &entity.AgentPublish{
		ID:          publishPO.ID,
		AgentID:     publishPO.AgentID,
		SpaceID:     publishPO.SpaceID,
		Version:     publishPO.Version,
		Connectors:  Connectors,
		VersionDesc: publishPO.VersionDesc,
		Status:      entity.PublishStatus(publishPO.Status),
		CreatorID:   publishPO.CreatorID,
		PublishedAt: publishPO.PublishedAt,
		CreatedAt:   publishPO.CreatedAt,
		UpdatedAt:   publishPO.UpdatedAt,
	}
}

func versionPo2DraftDo(draftVersionPO *model.SingleAgentVersion) *entity.AgentDraft {
	draftDO := &entity.AgentDraft{
		ID:             draftVersionPO.ID,
		AgentID:        draftVersionPO.AgentID,
		SpaceID:        draftVersionPO.SpaceID,
		CreatorID:      draftVersionPO.CreatorID,
		Name:           draftVersionPO.Name,
		Description:    draftVersionPO.Description,
		IconURI:        draftVersionPO.IconURI,
		Prompt:         draftVersionPO.Prompt,
		Plugin:         draftVersionPO.Plugin,
		Knowledge:      draftVersionPO.Knowledge,
		Workflow:       draftVersionPO.Workflow,
		DatabaseConfig: draftVersionPO.DatabaseConfig,
		BotMode:        entity.BotMode(draftVersionPO.BotMode),
	}
	if draftVersionPO.ModelInfo != nil {
		draftDO.ModelInfo = *draftVersionPO.ModelInfo
	}
	if draftVersionPO.OnboardingInfo != nil {
		draftDO.OnboardingInfo = *draftVersionPO.OnboardingInfo
	}
	return draftDO
}
