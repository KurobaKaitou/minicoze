package user

import (
	"github.com/KurobaKaitou/minicoze/backend/domain/user/service"
)

var UserApplicationSVC = &UserApplicationService{}

type UserApplicationService struct {
	DomainSVC service.UserService
}
