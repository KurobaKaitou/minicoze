package user

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/user/repository"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, generator idgen.IDGenerator) *UserApplicationService {
	return &UserApplicationService{
		DomainSVC: service.NewUserDomain(ctx, &service.Components{
			IDGen:    generator,
			UserRepo: repository.NewUserRepo(db),
		}),
	}
}
