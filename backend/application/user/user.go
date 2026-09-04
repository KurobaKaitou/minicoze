package user

import (
	"net/mail"

	"github.com/KurobaKaitou/minicoze/backend/domain/user/service"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC service.UserService
}

func isValidEmail(email string) bool {
	_, err := mail.ParseAddress(email)
	return err == nil
}
