package workflow

import (
	"context"

	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/repository"
	workflowService "github.com/KurobaKaitou/minicoze/backend/domain/workflow/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, idGen idgen.IDGenerator, userSVC userService.UserService) *ApplicationService {
	ApplicationSVC.DomainSVC = workflowService.NewWorkflowDomain(ctx, &workflowService.Components{
		DraftRepo:         repository.NewDraftRepo(db),
		MetaRepo:          repository.NewMetaRepo(db),
		ReferenceRepo:     repository.NewReferenceRepo(db),
		SnapshotRepo:      repository.NewSnapshotRepo(db),
		VersionRepo:       repository.NewVersionRepo(db),
		ExecutionRepo:     repository.NewExecutionRepo(db),
		NodeExecutionRepo: repository.NewNodeExecutionRepo(db),
		Executor:          executor.NewEinoExecutor(),
		IDGen:             idGen,
	})
	ApplicationSVC.UserSVC = userSVC
	return ApplicationSVC
}
