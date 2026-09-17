package dal

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/user/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
)

func (dao *SpaceDAO) AddSpaceUser(ctx context.Context, spaceUser *entity.SpaceUser) error {
	spaceUserPO := spaceUserDo2Po(spaceUser)
	return dao.query.SpaceUser.WithContext(ctx).Create(spaceUserPO)
}

func (dao *SpaceDAO) GetSpaceList(ctx context.Context, userID int64) ([]*entity.SpaceUser, error) {
	spaceUserPOs, err := dao.query.SpaceUser.WithContext(ctx).Where(dao.query.SpaceUser.UserID.Eq(userID)).Find()
	if err != nil {
		return nil, fmt.Errorf("get space user list error: %w", err)
	}
	return slices.Transform(spaceUserPOs, spaceUserPo2Do), nil
}

func spaceUserDo2Po(spaceUserDO *entity.SpaceUser) *model.SpaceUser {
	return &model.SpaceUser{
		SpaceID:  spaceUserDO.SpaceID,
		UserID:   spaceUserDO.UserID,
		RoleType: int32(spaceUserDO.RoleType),
	}
}

func spaceUserPo2Do(spaceUserPO *model.SpaceUser) *entity.SpaceUser {
	return &entity.SpaceUser{
		ID:        spaceUserPO.ID,
		SpaceID:   spaceUserPO.SpaceID,
		UserID:    spaceUserPO.UserID,
		RoleType:  entity.UserRoleType(spaceUserPO.RoleType),
		CreatedAt: spaceUserPO.CreatedAt,
		UpdatedAt: spaceUserPO.UpdatedAt,
	}

}
