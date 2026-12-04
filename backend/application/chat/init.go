package chat

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/application/chat/orchestrator"
	singleagent "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	conversation "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	knowledge "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/service"
	modelmgr "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	plugin "github.com/KurobaKaitou/minicoze/backend/domain/plugin/service"
	workflowService "github.com/KurobaKaitou/minicoze/backend/domain/workflow/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
)

func InitService(ctx context.Context, conversationSvc conversation.ConversationService, modelSvc modelmgr.ModelService, singleAgentSVC singleagent.SingleAgentService, pluginSVC plugin.PluginService, knowledgeSVC knowledge.KnowledgeService, workflowSVC workflowService.WorkflowService, executor oparser.Executor) *ApplicationService {
	ApplicationSVC.ModelSVC = modelSvc
	ApplicationSVC.ConversationSVC = conversationSvc
	ApplicationSVC.SingleAgentSVC = singleAgentSVC
	ApplicationSVC.PluginSVC = pluginSVC
	ApplicationSVC.KnowledgeSVC = knowledgeSVC
	ApplicationSVC.WorkflowSVC = workflowSVC
	ApplicationSVC.Executor = executor
	if ApplicationSVC.Orchestrators == nil {
		ApplicationSVC.Orchestrators = orchestrator.NewDefaultRegistry()
	}
	return ApplicationSVC
}
