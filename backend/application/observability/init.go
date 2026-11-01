package observability

import (
	agentService "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	conversationService "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	modelmgrService "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
)

func InitService(conversationSVC conversationService.ConversationService,
	userSVC userService.UserService,
	agentSVC agentService.SingleAgentService,
	modelSVC modelmgrService.ModelService,
) *ApplicationService {
	ApplicationSVC.ConversationSVC = conversationSVC
	ApplicationSVC.UserSVC = userSVC
	ApplicationSVC.AgentSVC = agentSVC
	ApplicationSVC.ModelSVC = modelSVC
	return ApplicationSVC
}
