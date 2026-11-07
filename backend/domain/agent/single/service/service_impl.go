package service

import (
	"context"
	"encoding/json"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/repository"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/pkg/conv"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

type Components struct {
	AgentDraftRepo   repository.AgentDraftRepository
	AgentPublishRepo repository.AgentPublishRepository
	IDGen            idgen.IDGenerator
}

func NewSingleAgentDomain(ctx context.Context, c *Components) SingleAgentService {
	return &serviceImpl{
		Components: c,
	}

}

type serviceImpl struct {
	*Components
}

func (s *serviceImpl) GetRunnableVersion(ctx context.Context, agentID, versionID, userID int64) (*entity.AgentDraft, *entity.AgentVersionInfo, error) {
	if agentID <= 0 || versionID <= 0 {
		return nil, nil, errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "agent id and version id are required"))
	}
	if _, err := s.getOwnedAgentDraft(ctx, agentID, userID); err != nil {
		return nil, nil, err
	}
	snapshot, ok, err := s.AgentPublishRepo.GetVersionByID(ctx, versionID)
	if err != nil {
		return nil, nil, err
	}
	if !ok || snapshot == nil {
		return nil, nil, errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "agent version not found"))
	}
	if snapshot.AgentID != agentID {
		return nil, nil, errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "version does not belong to this agent"))
	}
	info, _, err := s.AgentPublishRepo.GetVersionInfoByID(ctx, versionID)
	if err != nil {
		return nil, nil, err
	}
	return snapshot, info, nil
}

func (s *serviceImpl) ListVersions(ctx context.Context, agentID, userID int64) ([]*entity.AgentVersionInfo, error) {
	if _, err := s.getOwnedAgentDraft(ctx, agentID, userID); err != nil {
		return nil, err
	}
	versions, err := s.AgentPublishRepo.ListVersions(ctx, agentID)
	if err != nil {
		return nil, err
	}
	online, exists, err := s.AgentPublishRepo.GetLatestOnlineVersion(ctx, agentID)
	if err != nil {
		return nil, err
	}
	if exists {
		for _, v := range versions {
			v.Online = v.Version == online
		}
	}
	return versions, nil
}

func (s *serviceImpl) GetRunnableAgent(ctx context.Context, agentID int64, userID int64, draftMode bool) (*entity.AgentDraft, error) {
	if agentID <= 0 {
		return nil, errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "invalid agent id"))
	}
	if draftMode {
		return s.getOwnedAgentDraft(ctx, agentID, userID)
	}
	version, exists, err := s.AgentPublishRepo.GetLatestOnlineVersion(ctx, agentID)
	if err != nil {
		return nil, err
	}
	if !exists {
		return nil, errorx.New(errno.ErrAgentNotFoundCode, errorx.KV("msg", "agent has not online publish"))
	}
	if _, err := s.getOwnedAgentDraft(ctx, agentID, userID); err != nil {
		return nil, err
	}
	snapshot, snapshotExists, err := s.AgentPublishRepo.GetVersion(ctx, agentID, version)
	if err != nil {
		return nil, err
	}
	if !snapshotExists || snapshot == nil {
		return nil, errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "agent version snapshot is missing"))
	}
	return snapshot, nil
}

func (s *serviceImpl) ListPublishHistory(ctx context.Context, agentID, userID int64) ([]*entity.AgentPublish, error) {
	draftDO, err := s.getOwnedAgentDraft(ctx, agentID, userID)
	if err != nil {
		return nil, err
	}
	publishDOs, err := s.AgentPublishRepo.ListHistory(ctx, draftDO.AgentID)
	if err != nil {
		return nil, err
	}
	return publishDOs, nil
}

func (s *serviceImpl) PublishDraft(ctx context.Context, params PublishVersionParams, userID int64) (string, error) {
	for i := range params.Connectors {
		if valid := entity.PublishedConnector(params.Connectors[i]).Valid(); !valid {
			return "", errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "invalid connector"))
		}
	}
	draftDO, err := s.getOwnedAgentDraft(ctx, params.AgentID, userID)
	if err != nil {
		return "", err
	}
	publishDO := &entity.AgentPublish{
		AgentID:     draftDO.AgentID,
		SpaceID:     draftDO.SpaceID,
		Connectors:  params.Connectors,
		VersionDesc: params.VersionDesc,
		Status:      entity.OnlineStatus,
		CreatorID:   userID,
		PublishedAt: time.Now().UnixMilli(),
	}
	version, err := s.IDGen.GenID(ctx)
	if err != nil {
		return "", err
	}
	err = s.AgentPublishRepo.Publish(ctx, publishDO, conv.Int64ToStr(version))
	if err != nil {
		return "", err
	}
	return publishDO.Version, nil
}

func (s *serviceImpl) getOwnedAgentDraft(ctx context.Context, agentID, userID int64) (*entity.AgentDraft, error) {
	draftDO, err := s.AgentDraftRepo.GetByAgentID(ctx, agentID)
	if err != nil {
		return nil, err
	}
	if draftDO.CreatorID != userID {
		return nil, errorx.New(errno.ErrAgentNotFoundCode)
	}
	return draftDO, nil
}

func (s *serviceImpl) CreateDraft(ctx context.Context, params CreateDraftParams) (*entity.AgentDraft, error) {
	agentID, err := s.IDGen.GenID(ctx)
	if err != nil {
		return nil, errorx.WrapByCode(err, errno.ErrAgentInvalidParamCode)
	}
	draftDO := &entity.AgentDraft{
		AgentID:     agentID,
		SpaceID:     params.SpaceID,
		Name:        params.Name,
		Description: params.Description,
		IconURI:     params.IconURI,
		ModelInfo:   params.ModelInfo,
		Prompt:      params.Prompt,
		CreatorID:   params.CreatorID,
		BotMode:     entity.BotModeSingleAgent,
	}
	if err = s.AgentDraftRepo.Create(ctx, draftDO); err != nil {
		return nil, errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "failed to create agentDraft"))
	}
	draftDO, err = s.AgentDraftRepo.GetByAgentID(ctx, agentID)
	if err != nil {
		return nil, err
	}
	return draftDO, nil
}

func (s *serviceImpl) GetDraft(ctx context.Context, agentID, userID int64) (*entity.AgentDraft, error) {
	if agentID <= 0 {
		return nil, errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "invalid agent id"))
	}
	draftDO, err := s.getOwnedAgentDraft(ctx, agentID, userID)
	if err != nil {
		return nil, err
	}
	return draftDO, nil
}

func (s *serviceImpl) ListDrafts(ctx context.Context, spaceID int64) ([]*entity.AgentDraft, error) {
	if spaceID <= 0 {
		return nil, errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "invalid space id"))
	}
	draftDOs, err := s.AgentDraftRepo.ListBySpace(ctx, spaceID)
	if err != nil {
		return nil, err
	}
	return draftDOs, nil
}

func (s *serviceImpl) UpdateDraft(ctx context.Context, params UpdateDraftParams, userID int64) (*entity.AgentDraft, error) {
	draftDO, err := s.getOwnedAgentDraft(ctx, params.AgentID, userID)
	if err != nil {
		return nil, err
	}
	if params.Name != nil {
		draftDO.Name = *params.Name
	}
	if params.Description != nil {
		draftDO.Description = *params.Description
	}
	if params.IconURI != nil {
		draftDO.IconURI = *params.IconURI
	}
	if params.ModelInfo != nil {
		draftDO.ModelInfo = *params.ModelInfo
	}
	if params.Prompt != nil {
		draftDO.Prompt = *params.Prompt
	}
	if params.OnboardingInfo != nil {
		draftDO.OnboardingInfo = *params.OnboardingInfo
	}
	if params.Plugin != nil {
		draftDO.Plugin = *params.Plugin
	}
	if params.Knowledge != nil {
		draftDO.Knowledge = *params.Knowledge
	}
	if params.Workflow != nil {
		draftDO.Workflow = *params.Workflow
	}
	if params.DatabaseConfig != nil {
		draftDO.DatabaseConfig = *params.DatabaseConfig
	}
	if params.ShortcutCommand != nil {
		var arr []json.RawMessage
		if err := json.Unmarshal([]byte(*params.ShortcutCommand), &arr); err != nil {
			return nil, errorx.New(errno.ErrAgentInvalidParamCode,
				errorx.KV("msg", "shortcut_command must be a JSON array"))
		}
		draftDO.ShortcutCommand = *params.ShortcutCommand
	}
	err = s.AgentDraftRepo.Update(ctx, draftDO)
	if err != nil {
		return nil, err
	}
	draftDO, err = s.AgentDraftRepo.GetByAgentID(ctx, params.AgentID)
	if err != nil {
		return nil, err
	}
	return draftDO, nil
}

func (s *serviceImpl) DeleteDraft(ctx context.Context, agentID, userID int64) error {
	if agentID <= 0 {
		return errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "invalid agent id"))
	}
	_, err := s.getOwnedAgentDraft(ctx, agentID, userID)
	if err != nil {
		return err
	}
	return s.AgentDraftRepo.Delete(ctx, agentID)
}
