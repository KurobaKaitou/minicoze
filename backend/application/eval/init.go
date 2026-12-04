package eval

import (
	"context"

	chatApp "github.com/KurobaKaitou/minicoze/backend/application/chat"
	agentService "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	conversationService "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	evalRepository "github.com/KurobaKaitou/minicoze/backend/domain/eval/repository"
	evalService "github.com/KurobaKaitou/minicoze/backend/domain/eval/service"
	knowledgeService "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/service"
	modelmgrService "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	workflowService "github.com/KurobaKaitou/minicoze/backend/domain/workflow/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB,
	userSVC userService.UserService,
	modelSVC modelmgrService.ModelService,
	conversationSVC conversationService.ConversationService,
	agentSVC agentService.SingleAgentService,
	chatSVC *chatApp.ApplicationService,
	knowledgeSVC knowledgeService.KnowledgeService,
	workflowSVC workflowService.WorkflowService,
) *ApplicationService {
	ApplicationSVC.DomainSVC = evalService.NewEvalDomain(ctx, &evalService.Components{
		DatasetRepo: evalRepository.NewDatasetRepo(db),
		CaseRepo:    evalRepository.NewCaseRepo(db),
		RunRepo:     evalRepository.NewRunRepo(db),
		ResultRepo:  evalRepository.NewResultRepo(db),
		Judge:       newJudgeClient(modelSVC),
	})
	ApplicationSVC.UserSVC = userSVC
	ApplicationSVC.ModelSVC = modelSVC
	ApplicationSVC.ConversationSVC = conversationSVC
	ApplicationSVC.AgentSVC = agentSVC
	ApplicationSVC.ChatSVC = chatSVC
	ApplicationSVC.KnowledgeSVC = knowledgeSVC
	ApplicationSVC.WorkflowSVC = workflowSVC
	if n, err := ApplicationSVC.DomainSVC.MarkInterruptedRuns(ctx); err != nil {
		logs.CtxErrorf(ctx, "[eval] mark interrupted runs failed: %v", err)
	} else if n > 0 {
		logs.CtxWarnf(ctx, "[eval] marked %d interrupted eval runs as failed", n)
	}
	return ApplicationSVC
}
