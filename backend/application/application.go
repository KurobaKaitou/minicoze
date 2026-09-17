package application

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/application/agent"
	"github.com/KurobaKaitou/minicoze/backend/application/base/appinfra"
	"github.com/KurobaKaitou/minicoze/backend/application/chat"
	"github.com/KurobaKaitou/minicoze/backend/application/conversation"
	"github.com/KurobaKaitou/minicoze/backend/application/modelmgr"
	"github.com/KurobaKaitou/minicoze/backend/application/user"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ctxcache"
)

type basicServices struct {
	infra           *appinfra.AppDependencies
	userSVC         *user.ApplicationService
	modelSVC        *modelmgr.ApplicationService
	conversationSVC *conversation.ApplicationService
	chatSVC         *chat.ApplicationService
	agentSVC        *agent.ApplicationService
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
	// agent
	agentSVC, agentDomain := agent.InitService(ctx, infra.DB, infra.IDGenSVC, userDomain)
	// conversation
	conversationSVC, conversationDomain := conversation.InitService(ctx, infra.DB, infra.IDGenSVC, modelDomain, agentDomain)
	// chat
	chatSVC := chat.InitService(ctx, conversationDomain, modelDomain, agentDomain)
	return &basicServices{
		infra:           infra,
		userSVC:         userSVC,
		modelSVC:        modelSVC,
		conversationSVC: conversationSVC,
		chatSVC:         chatSVC,
		agentSVC:        agentSVC,
	}, nil
}
