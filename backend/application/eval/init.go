package eval

import (
	"context"

	conversationService "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	evalRepository "github.com/KurobaKaitou/minicoze/backend/domain/eval/repository"
	evalService "github.com/KurobaKaitou/minicoze/backend/domain/eval/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, userSVC userService.UserService, conversationSVC conversationService.ConversationService) *ApplicationService {
	ApplicationSVC.DomainSVC = evalService.NewEvalDomain(ctx, &evalService.Components{
		DatasetRepo: evalRepository.NewDatasetRepo(db),
		CaseRepo:    evalRepository.NewCaseRepo(db),
	})
	ApplicationSVC.UserSVC = userSVC
	ApplicationSVC.ConversationSVC = conversationSVC
	return ApplicationSVC
}
