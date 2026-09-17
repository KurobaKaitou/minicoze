package dal

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/user/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/internal/dal/query"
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
	count, err := dao.query.SpaceUser.Where(dao.query.SpaceUser.SpaceID.Eq(spaceID), dao.query.SpaceUser.UserID.Eq(userID)).Count()
	if err != nil {
		return false, fmt.Errorf("count space number :%w", err)
	}
	return count > 0, nil
}

func (dao *SpaceDAO) CreateSpace(ctx context.Context, space *model.Space) error {
	return dao.query.Space.WithContext(ctx).Create(space)
}

func (dao *SpaceDAO) GetSpaceByIDs(ctx context.Context, spaceIDs []int64) ([]*model.Space, error) {
	return dao.query.Space.WithContext(ctx).Where(dao.query.Space.ID.In(spaceIDs...)).Find()
}
