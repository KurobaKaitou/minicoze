package repository

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/user/internal/dal"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/internal/dal/model"
	"gorm.io/gorm"
)

func NewUserRepo(db *gorm.DB) UserRepository {
	return dal.NewUserDAO(db)
}

func NewSpaceRepo(db *gorm.DB) SpaceRepository {
	return dal.NewSpaceDAO(db)
}

type UserRepository interface {
	UpdateSessionKey(ctx context.Context, userID int64, sessionKey string) error
	ClearSessionKey(ctx context.Context, userID int64) error
	GetUserByEmail(ctx context.Context, email string) (*model.User, bool, error)
	GetUserByID(ctx context.Context, userID int64) (*model.User, error)
	CheckUniqueNameExist(ctx context.Context, uniqueName string) (bool, error)
	CheckEmailExist(ctx context.Context, email string) (bool, error)
	CreateUser(ctx context.Context, user *model.User) error
	GetUserBySessionKey(ctx context.Context, sessionKey string) (*model.User, bool, error)
	UpdateProfile(ctx context.Context, userID int64, updates map[string]interface{}) error
	UpdateAvatar(ctx context.Context, userID int64, iconURI string) error
	ChangePassword(ctx context.Context, userID int64, password string) error
}

type SpaceRepository interface {
	CreateSpace(ctx context.Context, space *model.Space) error
	GetSpaceByIDs(ctx context.Context, spaceIDs []int64) ([]*model.Space, error)
	AddSpaceUser(ctx context.Context, spaceUser *model.SpaceUser) error
	GetSpaceList(ctx context.Context, userID int64) ([]*model.SpaceUser, error)
	IsSpaceMember(ctx context.Context, spaceID int64, userID int64) (bool, error)
}
