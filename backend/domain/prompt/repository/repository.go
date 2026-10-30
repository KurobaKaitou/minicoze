package repository

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/prompt/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/prompt/internal/dal"
	"gorm.io/gorm"
)

func NewPromptRepo(db *gorm.DB) PromptRepository {
	return dal.NewPromptDAO(db)
}

type PromptRepository interface {
	Create(ctx context.Context, promptDO *entity.Prompt) error

	GetByID(ctx context.Context, promptID int64) (*entity.Prompt, error)

	ListBySpace(ctx context.Context, spaceID int64) ([]*entity.Prompt, error)

	Update(ctx context.Context, promptDO *entity.Prompt) error

	Delete(ctx context.Context, promptID int64) error
}
