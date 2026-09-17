package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/repository"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

type Components struct {
	AgentDraftRepo repository.AgentDraftRepository
	IDGen          idgen.IDGenerator
}

func NewSingleAgentDomain(ctx context.Context, c *Components) SingleAgentService {
	return &serviceImpl{
		Components: c,
	}

}

type serviceImpl struct {
	*Components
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

func (s *serviceImpl) GetDraft(ctx context.Context, agentID int64) (*entity.AgentDraft, error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if agentID <= 0 {
		return nil, errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "invalid agent id"))
	}
	draftDO, err := s.getOwnedAgentDraft(ctx, agentID, uid)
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

func (s *serviceImpl) UpdateDraft(ctx context.Context, params UpdateDraftParams) (*entity.AgentDraft, error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	draftDO, err := s.getOwnedAgentDraft(ctx, params.AgentID, uid)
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

func (s *serviceImpl) DeleteDraft(ctx context.Context, agentID int64) error {
	if agentID <= 0 {
		return errorx.New(errno.ErrAgentInvalidParamCode, errorx.KV("msg", "invalid agent id"))
	}
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	_, err := s.getOwnedAgentDraft(ctx, agentID, uid)
	if err != nil {
		return err
	}
	return s.AgentDraftRepo.Delete(ctx, agentID)
}
