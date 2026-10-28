package dal

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/user/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"gorm.io/gorm"
)

func NewSpaceDAO(db *gorm.DB) *SpaceDAO {
	return &SpaceDAO{
		query: query.Use(db),
	}
}

type SpaceDAO struct {
	query *query.Query
}

func (dao *SpaceDAO) IsSpaceMember(ctx context.Context, spaceID int64, userID int64) (bool, error) {
	count, err := dao.query.SpaceUser.WithContext(ctx).
		Where(dao.query.SpaceUser.SpaceID.Eq(spaceID), dao.query.SpaceUser.UserID.Eq(userID)).
		Count()
	if err != nil {
		return false, fmt.Errorf("count space number :%w", err)
	}
	return count > 0, nil
}

func (dao *SpaceDAO) CreateSpace(ctx context.Context, spaceDO *entity.Space) error {
	spacePO := spaceDo2Po(spaceDO)
	return dao.query.Space.WithContext(ctx).Create(spacePO)
}

func (dao *SpaceDAO) GetSpaceByIDs(ctx context.Context, spaceIDs []int64) ([]*entity.Space, error) {
	spacePOs, err := dao.query.Space.WithContext(ctx).Where(dao.query.Space.ID.In(spaceIDs...)).Find()
	if err != nil {
		return nil, fmt.Errorf("get spaces error: %w", err)
	}
	return slices.Transform(spacePOs, spacePo2Do), nil
}

func spaceDo2Po(spaceDO *entity.Space) *model.Space {
	return &model.Space{
		ID:          spaceDO.ID,
		OwnerID:     spaceDO.OwnerID,
		Name:        spaceDO.Name,
		Description: spaceDO.Description,
		IconURI:     spaceDO.IconURL,
		CreatorID:   spaceDO.CreatorID,
	}
}

func spacePo2Do(spacePO *model.Space) *entity.Space {
	return &entity.Space{
		ID:          spacePO.ID,
		OwnerID:     spacePO.OwnerID,
		Name:        spacePO.Name,
		Description: spacePO.Description,
		IconURL:     spacePO.IconURI,
		CreatorID:   spacePO.CreatorID,
		CreatedAt:   spacePO.CreatedAt,
		UpdatedAt:   spacePO.UpdatedAt,
	}

}
