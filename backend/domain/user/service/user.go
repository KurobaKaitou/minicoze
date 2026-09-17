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

type UpdateProfileRequest struct {
	UserID      int64
	Name        *string
	UniqueName  *string
	Description *string
	Locale      *string
}

type ValidateProfileUpdateRequest struct {
	UniqueName *string
	Email      *string
}

type ValidateProfileUpdateResult int

const (
	ValidateSuccess             ValidateProfileUpdateResult = 0
	UniqueNameExist             ValidateProfileUpdateResult = 2
	UniqueNameTooShortOrTooLong ValidateProfileUpdateResult = 3
	EmailExist                  ValidateProfileUpdateResult = 5
)

type ValidateProfileUpdateResponse struct {
	Code ValidateProfileUpdateResult
	Msg  string
}

type UserService interface {
	Create(ctx context.Context, req *CreateUserRequest) (user *entity.User, err error)
	Login(ctx context.Context, email, password string) (user *entity.User, err error)
	Logout(ctx context.Context, userID int64) (err error)
	GetUserInfo(ctx context.Context, userID int64) (user *entity.User, err error)
	ValidateSession(ctx context.Context, sessionKey string) (session *entity.Session, exist bool, err error)
	UpdateProfile(ctx context.Context, req *UpdateProfileRequest) (err error)
	ValidateProfileUpdate(ctx context.Context, req *ValidateProfileUpdateRequest) (resp *ValidateProfileUpdateResponse, err error)
	UpdateAvatar(ctx context.Context, userID int64, ext string, avatar []byte) (url string, err error)
	ChangePassword(ctx context.Context, userID int64, oldPassword string, newPassword string) (err error)
	ResetPassword(ctx context.Context, email, newPassword string) (err error)
	GetUserSpaceList(ctx context.Context, userID int64) (spaces []*entity.Space, err error)
	GetUserSpaceBySpaceIDs(ctx context.Context, spaceIDs []int64) (spaces []*entity.Space, err error)

	CheckSpaceMembership(ctx context.Context, spaceID int64, userID int64) error
}
