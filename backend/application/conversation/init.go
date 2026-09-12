package conversation

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/repository"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, generator idgen.IDGenerator) (*ApplicationService, service.ConversationService) {
	domainSVC := service.NewConversationDomain(ctx, &service.Components{
		ConversationRepo: repository.NewConversationRepo(db),
		MessageRepo:      repository.NewMessageRepo(db),
		RunRepo:          repository.NewRunRepo(db),
		IDGen:            generator,
	})
	ApplicationSVC.DomainSVC = domainSVC
	return ApplicationSVC, domainSVC
}
