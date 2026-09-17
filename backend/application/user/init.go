package user

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/user/repository"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/cache"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, generator idgen.IDGenerator, cacheCli cache.Cmdable, hmacKey []byte) (*ApplicationService, service.UserService) {
	domain := service.NewUserDomain(ctx, &service.Components{
		IDGen:          generator,
		UserRepo:       repository.NewUserRepo(db),
		SpaceRepo:      repository.NewSpaceRepo(db),
		SessionHMACKey: hmacKey,
	})
	ApplicationSVC.DomainSVC = domain
	ApplicationSVC.CacheCli = cacheCli
	return ApplicationSVC, domain
}
