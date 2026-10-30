package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/prompt/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/prompt/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/prompt/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
)

func NewPromptDAO(db *gorm.DB) *PromptDAO {
	return &PromptDAO{
		query: query.Use(db),
	}
}

type PromptDAO struct {
	query *query.Query
}

func (dao *PromptDAO) Create(ctx context.Context, promptDO *entity.Prompt) error {
	promptPO := promptDo2Po(promptDO)
	if err := dao.query.PromptResource.WithContext(ctx).Create(promptPO); err != nil {
		return mapConstraintError(fmt.Errorf("create prompt: %w", err), promptDO.Name)
	}
	promptDO.ID = promptPO.ID
	return nil
}

func (dao *PromptDAO) GetByID(ctx context.Context, promptID int64) (*entity.Prompt, error) {
	promptPO, err := dao.query.PromptResource.WithContext(ctx).Where(dao.query.PromptResource.ID.Eq(promptID)).First()
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, fmt.Errorf("get prompt %d: %w", promptID, err)
	}
	return promptPo2Do(promptPO), nil
}

func (dao *PromptDAO) ListBySpace(ctx context.Context, spaceID int64) ([]*entity.Prompt, error) {
	promptPOs, err := dao.query.PromptResource.WithContext(ctx).Where(
		dao.query.PromptResource.SpaceID.Eq(spaceID),
	).Find()
	if err != nil {
		return nil, fmt.Errorf("list prompts of space %d: %w", spaceID, err)
	}
	return slices.Transform(promptPOs, promptPo2Do), nil
}

func (dao *PromptDAO) Update(ctx context.Context, promptDO *entity.Prompt) error {
	res, err := dao.query.PromptResource.WithContext(ctx).Where(
		dao.query.PromptResource.ID.Eq(promptDO.ID),
	).UpdateSimple(
		dao.query.PromptResource.Name.Value(promptDO.Name),
		dao.query.PromptResource.Description.Value(promptDO.Description),
		dao.query.PromptResource.PromptText.Value(promptDO.PromptText),
	)
	if err != nil {
		return mapConstraintError(fmt.Errorf("update prompt %d: %w", promptDO.ID, err), promptDO.Name)
	}
	if res.RowsAffected == 0 {
		return errorx.New(errno.ErrPromptNotFoundCode)
	}
	promptDO.UpdatedAt = time.Now().UnixMilli()
	return nil
}

func (dao *PromptDAO) Delete(ctx context.Context, promptID int64) error {
	res, err := dao.query.PromptResource.WithContext(ctx).Where(
		dao.query.PromptResource.ID.Eq(promptID),
	).Updates(map[string]interface{}{
		"deleted_at": time.Now().UnixMilli(),
	})
	if err != nil {
		return fmt.Errorf("delete prompt %d: %w", promptID, err)
	}
	if res.RowsAffected == 0 {
		return errorx.New(errno.ErrPromptNotFoundCode)
	}
	return nil
}

func promptDo2Po(promptDO *entity.Prompt) *model.PromptResource {
	return &model.PromptResource{
		ID:          promptDO.ID,
		SpaceID:     promptDO.SpaceID,
		Name:        promptDO.Name,
		Description: promptDO.Description,
		PromptText:  promptDO.PromptText,
		Status:      int16(promptDO.Status),
		CreatorID:   promptDO.CreatorID,
	}
}

func mapConstraintError(err error, name string) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		return err
	}
	switch pgErr.ConstraintName {
	case "uniq_prompt_resource_space_name":
		return errorx.New(errno.ErrPromptDuplicateNameCode, errorx.KV("name", name))
	default:
		return err
	}
}

func promptPo2Do(promptPO *model.PromptResource) *entity.Prompt {
	return &entity.Prompt{
		ID:          promptPO.ID,
		SpaceID:     promptPO.SpaceID,
		Name:        promptPO.Name,
		Description: promptPO.Description,
		PromptText:  promptPO.PromptText,
		Status:      entity.PromptStatus(promptPO.Status),
		CreatorID:   promptPO.CreatorID,
		CreatedAt:   promptPO.CreatedAt,
		UpdatedAt:   promptPO.UpdatedAt,
	}
}
