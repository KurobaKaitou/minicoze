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

type UserRepository interface {
	GetUserByEmail(ctx context.Context, email string) (*model.User, bool, error)
	CheckUniqueNameExist(ctx context.Context, uniqueName string) (bool, error)
	CheckEmailExist(ctx context.Context, email string) (bool, error)
	CreateUser(ctx context.Context, user *model.User) error
}
