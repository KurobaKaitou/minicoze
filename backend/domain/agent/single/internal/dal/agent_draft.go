package dal

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/ternary"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewAgentDraftDAO(db *gorm.DB) *AgentDraftDAO {
	return &AgentDraftDAO{
		query: query.Use(db),
	}
}

type AgentDraftDAO struct {
	query *query.Query
}

func (dao *AgentDraftDAO) Create(ctx context.Context, draftDO *entity.AgentDraft) error {
	draftPO := agentDraftDo2Po(draftDO)
	err := dao.query.SingleAgentDraft.WithContext(ctx).Create(draftPO)
	if err != nil {
		return fmt.Errorf("create agent draft: %w", err)
	}
	draftDO.ID = draftPO.ID
	return nil
}

func (dao *AgentDraftDAO) GetByAgentID(ctx context.Context, agentID int64) (*entity.AgentDraft, error) {
	draftPO, err := dao.query.SingleAgentDraft.WithContext(ctx).Where(dao.query.SingleAgentDraft.AgentID.Eq(agentID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errorx.New(errno.ErrAgentNotFoundCode)
	}
	if err != nil {
		return nil, fmt.Errorf("get agent draft: %w", err)
	}
	return agentDraftPo2Do(draftPO), nil
}

func (dao *AgentDraftDAO) ListBySpace(ctx context.Context, spaceID int64) ([]*entity.AgentDraft, error) {
	draftPOs, err := dao.query.SingleAgentDraft.WithContext(ctx).Where(dao.query.SingleAgentDraft.SpaceID.Eq(spaceID)).Find()
	if err != nil {
		return nil, fmt.Errorf("list agent drafts: %w", err)
	}
	return slices.Transform(draftPOs, agentDraftPo2Do), nil
}

func (dao *AgentDraftDAO) Update(ctx context.Context, draftDO *entity.AgentDraft) error {
	draftPO := agentDraftDo2Po(draftDO)
	draftPO.UpdatedAt = time.Now().UnixMilli()

	_, err := dao.query.SingleAgentDraft.WithContext(ctx).
		Where(dao.query.SingleAgentDraft.ID.Eq(draftPO.ID)).
		Select(
			dao.query.SingleAgentDraft.Name,
			dao.query.SingleAgentDraft.Description,
			dao.query.SingleAgentDraft.IconURI,
			dao.query.SingleAgentDraft.ModelInfo,
			dao.query.SingleAgentDraft.Prompt,
			dao.query.SingleAgentDraft.OnboardingInfo,
			dao.query.SingleAgentDraft.Plugin,
			dao.query.SingleAgentDraft.Knowledge,
			dao.query.SingleAgentDraft.Workflow,
			dao.query.SingleAgentDraft.DatabaseConfig,
			dao.query.SingleAgentDraft.ShortcutCommand,
			dao.query.SingleAgentDraft.BotMode,
			dao.query.SingleAgentDraft.UpdatedAt,
		).Updates(draftPO)
	if err != nil {
		return fmt.Errorf("update agent draft: %w", err)
	}
	return nil
}

func (dao *AgentDraftDAO) Delete(ctx context.Context, agentID int64) error {
	_, err := dao.query.SingleAgentDraft.WithContext(ctx).Where(dao.query.SingleAgentDraft.AgentID.Eq(agentID)).Updates(map[string]interface{}{
		"deleted_at": time.Now().UnixMilli(),
	})
	if err != nil {
		return fmt.Errorf("delete agent draft: %w", err)
	}
	return nil
}

func agentDraftDo2Po(draftDO *entity.AgentDraft) *model.SingleAgentDraft {
	modelInfo := draftDO.ModelInfo
	onboardingInfo := draftDO.OnboardingInfo
	return &model.SingleAgentDraft{
		ID:              draftDO.ID,
		AgentID:         draftDO.AgentID,
		SpaceID:         draftDO.SpaceID,
		CreatorID:       draftDO.CreatorID,
		Name:            draftDO.Name,
		Description:     draftDO.Description,
		IconURI:         draftDO.IconURI,
		ModelInfo:       &modelInfo,
		Prompt:          draftDO.Prompt,
		OnboardingInfo:  &onboardingInfo,
		Plugin:          jsonOr(draftDO.Plugin, "[]"),
		Knowledge:       jsonOr(draftDO.Knowledge, "{}"),
		Workflow:        jsonOr(draftDO.Workflow, "[]"),
		DatabaseConfig:  jsonOr(draftDO.DatabaseConfig, "[]"),
		ShortcutCommand: jsonOr(draftDO.ShortcutCommand, "[]"),
		BotMode:         int16(draftDO.BotMode),
	}
}

func agentDraftPo2Do(draftPO *model.SingleAgentDraft) *entity.AgentDraft {
	draftDO := &entity.AgentDraft{
		ID:              draftPO.ID,
		AgentID:         draftPO.AgentID,
		SpaceID:         draftPO.SpaceID,
		CreatorID:       draftPO.CreatorID,
		Name:            draftPO.Name,
		Description:     draftPO.Description,
		IconURI:         draftPO.IconURI,
		Prompt:          draftPO.Prompt,
		Plugin:          draftPO.Plugin,
		Knowledge:       draftPO.Knowledge,
		Workflow:        draftPO.Workflow,
		DatabaseConfig:  draftPO.DatabaseConfig,
		ShortcutCommand: draftPO.ShortcutCommand,
		BotMode:         entity.BotMode(draftPO.BotMode),
		CreatedAt:       draftPO.CreatedAt,
		UpdatedAt:       draftPO.UpdatedAt,
	}
	if draftPO.ModelInfo != nil {
		modelInfo := draftPO.ModelInfo
		draftDO.ModelInfo = *modelInfo
	}
	if draftPO.OnboardingInfo != nil {
		onboardingInfo := draftPO.OnboardingInfo
		draftDO.OnboardingInfo = *onboardingInfo
	}
	return draftDO
}

func jsonOr(value, fallback string) string {
	return ternary.IFElse(strings.TrimSpace(value) == "", fallback, value)
}
