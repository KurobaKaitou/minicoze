package repository

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/user/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/internal/dal"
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
	GetUserByEmail(ctx context.Context, email string) (*entity.User, bool, error)
	GetUserByID(ctx context.Context, userID int64) (*entity.User, error)
	CheckUniqueNameExist(ctx context.Context, uniqueName string) (bool, error)
	CheckEmailExist(ctx context.Context, email string) (bool, error)
	CreateUser(ctx context.Context, user *entity.User) error
	// CreateUserWithSpace 在同一事务内完成「建空间（space 为 nil 时跳过）→ 建用户 → 加入空间」
	CreateUserWithSpace(ctx context.Context, user *entity.User, space *entity.Space, spaceUser *entity.SpaceUser) error
	GetUserBySessionKey(ctx context.Context, sessionKey string) (*entity.User, bool, error)
	UpdateProfile(ctx context.Context, userID int64, updates map[string]interface{}) error
	UpdateAvatar(ctx context.Context, userID int64, iconURI string) error
	ChangePassword(ctx context.Context, userID int64, password string) error
}

type SpaceRepository interface {
	CreateSpace(ctx context.Context, space *entity.Space) error
	GetSpaceByIDs(ctx context.Context, spaceIDs []int64) ([]*entity.Space, error)
	AddSpaceUser(ctx context.Context, spaceUser *entity.SpaceUser) error
	GetSpaceList(ctx context.Context, userID int64) ([]*entity.SpaceUser, error)
	IsSpaceMember(ctx context.Context, spaceID int64, userID int64) (bool, error)
}
