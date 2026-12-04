package application

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/application/agent"
	"github.com/KurobaKaitou/minicoze/backend/application/base/appinfra"
	"github.com/KurobaKaitou/minicoze/backend/application/chat"
	"github.com/KurobaKaitou/minicoze/backend/application/conversation"
	"github.com/KurobaKaitou/minicoze/backend/application/eval"
	"github.com/KurobaKaitou/minicoze/backend/application/knowledge"
	"github.com/KurobaKaitou/minicoze/backend/application/modelmgr"
	"github.com/KurobaKaitou/minicoze/backend/application/observability"
	"github.com/KurobaKaitou/minicoze/backend/application/plugin"
	"github.com/KurobaKaitou/minicoze/backend/application/prompt"
	"github.com/KurobaKaitou/minicoze/backend/application/user"
	"github.com/KurobaKaitou/minicoze/backend/application/workflow"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ctxcache"
)

type basicServices struct {
	infra            *appinfra.AppDependencies
	userSVC          *user.ApplicationService
	modelSVC         *modelmgr.ApplicationService
	conversationSVC  *conversation.ApplicationService
	chatSVC          *chat.ApplicationService
	agentSVC         *agent.ApplicationService
	pluginSVC        *plugin.ApplicationService
	knowledgeSVC     *knowledge.ApplicationService
	promptSVC        *prompt.ApplicationService
	observabilitySVC *observability.ApplicationService
	evalSVC          *eval.ApplicationService
	workflowSVC      *workflow.ApplicationService
}

func Init(ctx context.Context) (err error) {
	ctx = ctxcache.Init(ctx)
	infra, err := appinfra.Init(ctx)
	if err != nil {
		return err
	}
	_, err = initBasicServices(ctx, infra)
	if err != nil {
		return fmt.Errorf("init - initBasicServices failed, err=%v", err)
	}
	return nil
}

func initBasicServices(ctx context.Context, infra *appinfra.AppDependencies) (*basicServices, error) {
	// user domain
	userSVC, userDomain := user.InitService(ctx, infra.DB, infra.IDGenSVC, infra.CacheCli, infra.SessionHMACKey)
	// model domain
	modelSVC, modelDomain := modelmgr.InitService(ctx, infra.DB, infra.Enc)
	// knowledge
	knowledgeSVC, knowledgeDomain := knowledge.InitService(ctx, infra.DB, infra.Storage, infra.IDGenSVC, infra.Producer, infra.Consumer, infra.DocParser, infra.Embedder, infra.VectorStore, infra.ESClient, infra.Reranker, userDomain)
	// plugin
	pluginSVC, pluginDomain := plugin.InitService(ctx, infra.DB, userDomain, modelDomain, infra.IDGenSVC, infra.Enc, infra.Parser, infra.Executor)
	// workflow
	workflowSVC, workflowDomain := workflow.InitService(ctx, infra.DB, infra.IDGenSVC, userDomain, modelDomain, knowledgeDomain, pluginDomain, infra.Executor)
	// agent
	agentSVC, agentDomain := agent.InitService(ctx, infra.DB, infra.IDGenSVC, workflowDomain, userDomain)
	// conversation
	conversationSVC, conversationDomain := conversation.InitService(ctx, infra.DB, infra.IDGenSVC, modelDomain, agentDomain)
	// chat
	chatSVC := chat.InitService(ctx, conversationDomain, modelDomain, agentDomain, pluginDomain, knowledgeDomain, workflowDomain, infra.Executor)
	// prompt
	promptSVC := prompt.InitService(ctx, infra.DB, userDomain)
	// observability
	observabilitySVC := observability.InitService(conversationDomain, userDomain, agentDomain, modelDomain)
	// eval
	evalSVC := eval.InitService(ctx, infra.DB, userDomain, modelDomain, conversationDomain, agentDomain, chatSVC, knowledgeDomain, workflowDomain)
	return &basicServices{
		infra:            infra,
		userSVC:          userSVC,
		modelSVC:         modelSVC,
		conversationSVC:  conversationSVC,
		chatSVC:          chatSVC,
		agentSVC:         agentSVC,
		pluginSVC:        pluginSVC,
		knowledgeSVC:     knowledgeSVC,
		promptSVC:        promptSVC,
		observabilitySVC: observabilitySVC,
		evalSVC:          evalSVC,
		workflowSVC:      workflowSVC,
	}, nil
}
