package conversation

import (
	"context"

	singleagent "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/repository"
	"github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, generator idgen.IDGenerator, modelSvc modelmgr.ModelService, singleAgentSVC singleagent.SingleAgentService) (*ApplicationService, service.ConversationService) {
	domainSVC := service.NewConversationDomain(ctx, &service.Components{
		ConversationRepo: repository.NewConversationRepo(db),
		MessageRepo:      repository.NewMessageRepo(db),
		RunRepo:          repository.NewRunRepo(db),
		SpanRepo:         repository.NewSpanRepo(db),
		IDGen:            generator,
	})
	ApplicationSVC.DomainSVC = domainSVC
	// 轨迹视图需要 join 模型/供应商名（run 里只有 model_id）
	ApplicationSVC.ModelSVC = modelSvc
	ApplicationSVC.SingleAgentSVC = singleAgentSVC
	return ApplicationSVC, domainSVC
}
