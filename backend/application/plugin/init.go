package plugin

import (
	"context"

	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/plugin/repository"
	plugin "github.com/KurobaKaitou/minicoze/backend/domain/plugin/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
	"github.com/KurobaKaitou/minicoze/backend/pkg/secret"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, userSVC service.UserService, modelSVC modelmgr.ModelService, generator idgen.IDGenerator, encryptor secret.Encryptor, parser oparser.Parser, executor oparser.Executor) (*ApplicationService, plugin.PluginService) {
	domainSVC := plugin.NewPluginDomain(ctx, &plugin.Components{
		IDGen:      generator,
		PluginRepo: repository.NewPluginRepo(db, encryptor),
		Parser:     parser,
		Executor:   executor,
	})
	ApplicationSVC.DomainSVC = domainSVC
	ApplicationSVC.UserSVC = userSVC
	ApplicationSVC.ModelSVC = modelSVC
	return ApplicationSVC, domainSVC
}
