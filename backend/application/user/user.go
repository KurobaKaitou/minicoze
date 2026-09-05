package user

import (
	"context"
	"fmt"
	"net/mail"

	"github.com/KurobaKaitou/minicoze/backend/api/model/passport"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC service.UserService
}

func isValidEmail(email string) bool {
	_, err := mail.ParseAddress(email)
	return err == nil
}

func (u *ApplicationService) Register(ctx context.Context, locale string, req *passport.RegisterRequest) (resp *passport.RegisterResponse, sessionKey string, err error) {

	if !isValidEmail(req.Email) {
		return nil, "", fmt.Errorf("invalid email")
	}

	_, err = u.DomainSVC.Create(ctx, &service.CreateUserRequest{
		Email:    req.GetEmail(),
		Password: req.GetPassword(),

		Locale: locale,
	})

	if err != nil {
		return nil, "", err
	}

	userInfo, err := u.DomainSVC.Login(ctx, req.GetEmail(), req.GetPassword())
	if err != nil {
		return nil, "", err
	}

	return &passport.RegisterResponse{
		Data: userDo2PassportTo(userInfo),
		Code: 0,
	}, userInfo.SessionKey, nil
}

func userDo2PassportTo(userDo *entity.User) *passport.User {
	var locale *string
	if userDo.Locale != "" {
		locale = ptr.Of(userDo.Locale)
	}

	return &passport.User{
		UserID:         userDo.UserID,
		Name:           userDo.Name,
		UserUniqueName: userDo.UniqueName,
		Email:          userDo.Email,
		Description:    userDo.Description,
		AvatarURL:      userDo.IconURL,
		Locale:         locale,
		CreateAt:       userDo.CreatedAt / 1000,
	}
}
