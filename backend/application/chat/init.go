package chat

import (
	"context"

	singleagent "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	conversation "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
)

func InitService(ctx context.Context, conversationSvc conversation.ConversationService, modelSvc modelmgr.ModelService, singleAgentSVC singleagent.SingleAgentService) *ApplicationService {
	ApplicationSVC.ModelSVC = modelSvc
	ApplicationSVC.ConversationSVC = conversationSvc
	ApplicationSVC.SingleAgentSVC = singleAgentSVC
	return ApplicationSVC
}
