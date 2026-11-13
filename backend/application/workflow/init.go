package workflow

import (
	"context"

	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	workflowRepository "github.com/KurobaKaitou/minicoze/backend/domain/workflow/repository"
	workflowService "github.com/KurobaKaitou/minicoze/backend/domain/workflow/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, idGen idgen.IDGenerator, userSVC userService.UserService) *ApplicationService {
	ApplicationSVC.DomainSVC = workflowService.NewWorkflowDomain(ctx, &workflowService.Components{
		DraftRepo:     workflowRepository.NewDraftRepo(db),
		MetaRepo:      workflowRepository.NewMetaRepo(db),
		ReferenceRepo: workflowRepository.NewReferenceRepo(db),
		SnapshotRepo:  workflowRepository.NewSnapshotRepo(db),
		VersionRepo:   workflowRepository.NewVersionRepo(db),
		IDGen:         idGen,
	})
	ApplicationSVC.UserSVC = userSVC
	return ApplicationSVC
}
