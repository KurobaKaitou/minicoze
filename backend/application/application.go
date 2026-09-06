package application

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/application/base/appinfra"
	"github.com/KurobaKaitou/minicoze/backend/application/user"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ctxcache"
)

type basicServices struct {
	infra   *appinfra.AppDependencies
	userSVC *user.ApplicationService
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
	userSVC := user.InitService(ctx, infra.DB, infra.IDGenSVC, infra.CacheCli)
	return &basicServices{
		infra:   infra,
		userSVC: userSVC,
	}, nil
}
