package chat

import (
	"context"

	conversation "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
)

func InitService(ctx context.Context, conversationSvc conversation.ConversationService, modelSvc modelmgr.ModelService) *ApplicationService {
	ApplicationSVC.ModelSVC = modelSvc
	ApplicationSVC.ConversationSVC = conversationSvc
	return ApplicationSVC
}
