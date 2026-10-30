package prompt

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/api/model/prompt"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	"github.com/KurobaKaitou/minicoze/backend/domain/prompt/entity"
	promptService "github.com/KurobaKaitou/minicoze/backend/domain/prompt/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC promptService.PromptService
	UserSVC   userService.UserService
}

func (s *ApplicationService) ListPrompt(ctx context.Context, req *prompt.ListPromptRequest) (resp *prompt.ListPromptResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err = s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	promptDOs, err := s.DomainSVC.List(ctx, req.GetSpaceID())
	if err != nil {
		return nil, err
	}
	return &prompt.ListPromptResponse{
		Code: 0,
		Data: slices.Transform(promptDOs, promptDo2To),
	}, nil
}

func (s *ApplicationService) CreatePrompt(ctx context.Context, req *prompt.CreatePromptRequest) (resp *prompt.CreatePromptResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	promptDO, err := s.DomainSVC.Create(ctx, promptService.CreatePromptParams{
		SpaceID:     req.GetSpaceID(),
		Name:        req.GetName(),
		Description: req.GetDescription(),
		Content:     req.GetContent(),
		UserID:      uid,
	})
	if err != nil {
		return nil, err
	}
	return &prompt.CreatePromptResponse{
		Code: 0,
		Data: promptDo2To(promptDO),
	}, nil
}

func (s *ApplicationService) UpdatePrompt(ctx context.Context, req *prompt.UpdatePromptRequest) (resp *prompt.UpdatePromptResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	promptDO, err := s.DomainSVC.Get(ctx, req.GetPromptID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, promptDO.SpaceID, uid); err != nil {
		return nil, err
	}
	promptDO, err = s.DomainSVC.Update(ctx, promptService.UpdatePromptParams{
		PromptID:    req.GetPromptID(),
		Name:        req.Name,
		Description: req.Description,
		Content:     req.Content,
	})
	if err != nil {
		return nil, err
	}
	return &prompt.UpdatePromptResponse{
		Code: 0,
		Data: promptDo2To(promptDO),
	}, nil
}

func (s *ApplicationService) DeletePrompt(ctx context.Context, req *prompt.DeletePromptRequest) (resp *prompt.DeletePromptResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	promptDO, err := s.DomainSVC.Get(ctx, req.GetPromptID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, promptDO.SpaceID, uid); err != nil {
		return nil, err
	}
	if err := s.DomainSVC.Delete(ctx, req.GetPromptID()); err != nil {
		return nil, err
	}
	return &prompt.DeletePromptResponse{
		Code: 0,
	}, nil
}

func promptDo2To(promptDO *entity.Prompt) *prompt.PromptInfo {
	return &prompt.PromptInfo{
		PromptID:    promptDO.ID,
		SpaceID:     promptDO.SpaceID,
		Name:        promptDO.Name,
		Description: promptDO.Description,
		Content:     promptDO.PromptText,
		CreatedAt:   promptDO.CreatedAt,
		UpdatedAt:   promptDO.UpdatedAt,
	}
}
