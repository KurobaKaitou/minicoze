package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/user/entity"
)

type CreateUserRequest struct {
	Email       string
	Password    string
	Name        string
	Description string
	SpaceID     int64
	Locale      string
}
type UserService interface {
	Create(ctx context.Context, req *CreateUserRequest) (user *entity.User, err error)
	Login(ctx context.Context, email, password string) (user *entity.User, err error)
	Logout(ctx context.Context, userID int64) (err error)
	GetUserInfo(ctx context.Context, userID int64) (user *entity.User, err error)
	ValidateSession(ctx context.Context, sessionKey string) (session *entity.Session, exist bool, err error)
}
