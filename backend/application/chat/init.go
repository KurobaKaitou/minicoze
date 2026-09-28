package chat

import (
	"context"

	singleagent "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	conversation "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/plugin/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
)

func InitService(ctx context.Context, conversationSvc conversation.ConversationService, modelSvc modelmgr.ModelService, singleAgentSVC singleagent.SingleAgentService, pluginSVC service.PluginService, executor oparser.Executor) *ApplicationService {
	ApplicationSVC.ModelSVC = modelSvc
	ApplicationSVC.ConversationSVC = conversationSvc
	ApplicationSVC.SingleAgentSVC = singleAgentSVC
	ApplicationSVC.PluginSVC = pluginSVC
	ApplicationSVC.Executor = executor
	return ApplicationSVC
}
