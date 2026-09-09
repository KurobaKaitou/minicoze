package modelmgr

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/repository"
	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/modelfetch"
	"github.com/KurobaKaitou/minicoze/backend/pkg/secret"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, encryptor secret.Encryptor) *ApplicationService {
	ApplicationSVC.DomainSVC = service.NewModelDomain(ctx, &service.Components{
		ProviderRepo: repository.NewProviderRepo(db, encryptor),
		ModelRepo:    repository.NewModelRepo(db),
		Fetcher:      modelfetch.New(),
	})
	ApplicationSVC.Encryptor = encryptor
	return ApplicationSVC
}
