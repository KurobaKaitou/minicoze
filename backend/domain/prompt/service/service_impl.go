package service

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/KurobaKaitou/minicoze/backend/domain/prompt/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/prompt/repository"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

const (
	// maxNameLen 与库里的 varchar(255) 不同：名字是列表里的一行，太长没意义
	maxNameLen = 64
	// maxDescriptionLen 对齐 varchar(255)
	maxDescriptionLen = 255
	// maxContentLen 防滥用：coze 的 mediumtext 是 16MB，我们按 200k 字符截断
	maxContentLen = 200_000
)

type Components struct {
	PromptRepo repository.PromptRepository
}

func NewPromptDomain(ctx context.Context, c *Components) PromptService {
	return &serviceImpl{
		Components: c,
	}
}

type serviceImpl struct {
	*Components
}

func (s *serviceImpl) Create(ctx context.Context, params CreatePromptParams) (*entity.Prompt, error) {
	if params.SpaceID <= 0 {
		return nil, invalidParam("space id is required")
	}
	name := strings.TrimSpace(params.Name)
	description := strings.TrimSpace(params.Description)
	if err := validate(name, description, params.Content); err != nil {
		return nil, err
	}
	promptDO := &entity.Prompt{
		SpaceID:     params.SpaceID,
		Name:        name,
		Description: description,
		PromptText:  params.Content,
		Status:      entity.PromptStatusEnabled,
		CreatorID:   params.UserID,
	}
	if err := s.PromptRepo.Create(ctx, promptDO); err != nil {
		return nil, err
	}
	return promptDO, nil
}

func (s *serviceImpl) Get(ctx context.Context, promptID int64) (*entity.Prompt, error) {
	if promptID <= 0 {
		return nil, invalidParam("prompt id is required")
	}
	promptDO, err := s.PromptRepo.GetByID(ctx, promptID)
	if err != nil {
		return nil, err
	}
	if promptDO == nil {
		return nil, errorx.New(errno.ErrPromptNotFoundCode)
	}
	return promptDO, nil
}

func (s *serviceImpl) List(ctx context.Context, spaceID int64) ([]*entity.Prompt, error) {
	if spaceID <= 0 {
		return nil, invalidParam("space id is required")
	}
	return s.PromptRepo.ListBySpace(ctx, spaceID)
}

func (s *serviceImpl) Update(ctx context.Context, params UpdatePromptParams) (*entity.Prompt, error) {
	promptDO, err := s.Get(ctx, params.PromptID)
	if err != nil {
		return nil, err
	}
	if params.Name != nil {
		promptDO.Name = strings.TrimSpace(*params.Name)
	}
	if params.Description != nil {
		promptDO.Description = strings.TrimSpace(*params.Description)
	}
	if params.Content != nil {
		promptDO.PromptText = *params.Content
	}
	if err := validate(promptDO.Name, promptDO.Description, promptDO.PromptText); err != nil {
		return nil, err
	}
	if err := s.PromptRepo.Update(ctx, promptDO); err != nil {
		return nil, err
	}
	return promptDO, nil
}

func (s *serviceImpl) Delete(ctx context.Context, promptID int64) error {
	if promptID <= 0 {
		return invalidParam("prompt id is required")
	}
	return s.PromptRepo.Delete(ctx, promptID)
}

func validate(name, description, content string) error {
	if name == "" {
		return invalidParam("prompt name is required")
	}
	if utf8.RuneCountInString(name) > maxNameLen {
		return invalidParam("prompt name is too long (max 64 characters)")
	}
	if utf8.RuneCountInString(description) > maxDescriptionLen {
		return invalidParam("prompt description is too long (max 255 characters)")
	}
	if strings.TrimSpace(content) == "" {
		return invalidParam("prompt content is required")
	}
	if utf8.RuneCountInString(content) > maxContentLen {
		return invalidParam("prompt content is too long (max 200000 characters)")
	}
	return nil
}

func invalidParam(msg string) error {
	return errorx.New(errno.ErrPromptInvalidParamCode, errorx.KV("msg", msg))
}
