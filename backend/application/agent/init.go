package agent

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/agent/single/repository"
	singleagent "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	user "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, generator idgen.IDGenerator, userSVC user.UserService) (*ApplicationService, singleagent.SingleAgentService) {
	domain := singleagent.NewSingleAgentDomain(ctx, &singleagent.Components{
		AgentDraftRepo:   repository.NewAgentDraftRepo(db),
		AgentPublishRepo: repository.NewAgentPublishRepo(db),
		IDGen:            generator,
	})
	ApplicationSVC.DomainSVC = domain
	ApplicationSVC.UserSVC = userSVC
	return ApplicationSVC, domain
}
