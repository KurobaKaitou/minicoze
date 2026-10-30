package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/prompt/entity"
)

type CreatePromptParams struct {
	SpaceID     int64
	Name        string
	Description string
	Content     string
	UserID      int64
}

type UpdatePromptParams struct {
	PromptID    int64
	Name        *string
	Description *string
	Content     *string
}
type PromptService interface {
	Create(ctx context.Context, params CreatePromptParams) (*entity.Prompt, error)

	Get(ctx context.Context, promptID int64) (*entity.Prompt, error)

	List(ctx context.Context, spaceID int64) ([]*entity.Prompt, error)

	Update(ctx context.Context, params UpdatePromptParams) (*entity.Prompt, error)

	Delete(ctx context.Context, promptID int64) error
}
