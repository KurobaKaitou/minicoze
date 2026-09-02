package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/user/entity"
)

type CreateUserRequest struct {
	Email       string
	Password    string
	Name        string
	UniqueName  string
	Description string
	SpaceID     int64
	Locale      string
}
type UserService interface {
	Create(ctx context.Context, req *CreateUserRequest) (user *entity.User, err error)
}
