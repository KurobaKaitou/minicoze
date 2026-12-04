package workflow

import (
	"context"

	conversationRepository "github.com/KurobaKaitou/minicoze/backend/domain/conversation/repository"
	knowledgeService "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/service"
	modelmgrService "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	pluginService "github.com/KurobaKaitou/minicoze/backend/domain/plugin/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/repository"
	workflowService "github.com/KurobaKaitou/minicoze/backend/domain/workflow/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, idGen idgen.IDGenerator, userSVC userService.UserService, modelSVC modelmgrService.ModelService, knowledgeSVC knowledgeService.KnowledgeService, pluginSVC pluginService.PluginService, exec oparser.Executor) (*ApplicationService, workflowService.WorkflowService) {
	spanRepo := conversationRepository.NewSpanRepo(db)
	spanAdapter := &nodeSpanAdapter{
		spanRepo: spanRepo,
	}
	events := newExecutionHub()
	workflowDomain := workflowService.NewWorkflowDomain(ctx, &workflowService.Components{
		DraftRepo:         repository.NewDraftRepo(db),
		MetaRepo:          repository.NewMetaRepo(db),
		ReferenceRepo:     repository.NewReferenceRepo(db),
		SnapshotRepo:      repository.NewSnapshotRepo(db),
		VersionRepo:       repository.NewVersionRepo(db),
		ExecutionRepo:     repository.NewExecutionRepo(db),
		NodeExecutionRepo: repository.NewNodeExecutionRepo(db),
		SpanTracer:        spanAdapter,
		SpanReader:        spanAdapter,
		EventSink:         events,
		EventSource:       events,
		Executor: executor.NewEinoExecutor(executor.Deps{
			ChatModel: &modelRuntime{ModelSVC: modelSVC},
			Retriever: &knowledgeRuntime{KnowledgeSVC: knowledgeSVC},
			Tools: &pluginRuntime{
				PluginSVC: pluginSVC,
				Exec:      exec,
			},
		}),
		IDGen: idGen,
	})
	ApplicationSVC.DomainSVC = workflowDomain
	ApplicationSVC.UserSVC = userSVC

	if n, err := ApplicationSVC.DomainSVC.MarkInterruptedExecutions(ctx); err != nil {
		logs.CtxErrorf(ctx, "[workflow] mark interrupted executions failed: %v", err)
	} else if n > 0 {
		logs.CtxWarnf(ctx, "[workflow] marked %d interrupted executions as failed", n)
	}
	return ApplicationSVC, workflowDomain
}
