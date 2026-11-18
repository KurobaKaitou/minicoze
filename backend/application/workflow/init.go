package workflow

import (
	"context"

	knowledgeService "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/service"
	modelmgrService "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	pluginService "github.com/KurobaKaitou/minicoze/backend/domain/plugin/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/repository"
	workflowService "github.com/KurobaKaitou/minicoze/backend/domain/workflow/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
	"gorm.io/gorm"
)

func InitService(ctx context.Context, db *gorm.DB, idGen idgen.IDGenerator, userSVC userService.UserService, modelSVC modelmgrService.ModelService, knowledgeSVC knowledgeService.KnowledgeService, pluginSVC pluginService.PluginService, exec oparser.Executor) *ApplicationService {
	ApplicationSVC.DomainSVC = workflowService.NewWorkflowDomain(ctx, &workflowService.Components{
		DraftRepo:         repository.NewDraftRepo(db),
		MetaRepo:          repository.NewMetaRepo(db),
		ReferenceRepo:     repository.NewReferenceRepo(db),
		SnapshotRepo:      repository.NewSnapshotRepo(db),
		VersionRepo:       repository.NewVersionRepo(db),
		ExecutionRepo:     repository.NewExecutionRepo(db),
		NodeExecutionRepo: repository.NewNodeExecutionRepo(db),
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
	ApplicationSVC.UserSVC = userSVC
	return ApplicationSVC
}
