package prompt

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/prompt/repository"
	promptService "github.com/KurobaKaitou/minicoze/backend/domain/prompt/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, userSVC userService.UserService) *ApplicationService {
	ApplicationSVC.DomainSVC = promptService.NewPromptDomain(ctx, &promptService.Components{
		PromptRepo: repository.NewPromptRepo(db),
	})
	ApplicationSVC.UserSVC = userSVC
	return ApplicationSVC
}
