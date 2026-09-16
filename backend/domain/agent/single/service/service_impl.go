package service

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/repository"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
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

func (s *serviceImpl) CreateDraft(ctx context.Context, params CreateDraftParams) (*entity.AgentDraft, error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	agentID, err := s.IDGen.GenID(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to generate agent id: %w", err)
	}
	draftDO := &entity.AgentDraft{
		AgentID:     agentID,
		SpaceID:     params.SpaceID,
		Name:        params.Name,
		Description: params.Description,
		IconURI:     params.IconURI,
		ModelInfo:   params.ModelInfo,
		Prompt:      params.Prompt,
		CreatorID:   uid,
	}
	if err = s.AgentDraftRepo.Create(ctx, draftDO); err != nil {
		return nil, fmt.Errorf("failed to create draft: %w", err)
	}
	draftDO, err = s.AgentDraftRepo.GetByAgentID(ctx, agentID)
	return draftDO, nil
}

func (s *serviceImpl) GetDraft(ctx context.Context, agentID int64) (*entity.AgentDraft, error) {
	//TODO implement me
	panic("implement me")
}

func (s *serviceImpl) ListDrafts(ctx context.Context, spaceID int64) ([]*entity.AgentDraft, error) {
	//TODO implement me
	panic("implement me")
}

func (s *serviceImpl) UpdateDraft(ctx context.Context, params UpdateDraftParams) (*entity.AgentDraft, error) {
	//TODO implement me
	panic("implement me")
}

func (s *serviceImpl) DeleteDraft(ctx context.Context, agentID, operatorID int64) error {
	//TODO implement me
	panic("implement me")
}
