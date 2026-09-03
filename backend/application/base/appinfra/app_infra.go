package appinfra

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/infra/cache"
	"github.com/KurobaKaitou/minicoze/backend/infra/cache/impl/redis"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen/impl/idgen"
	"github.com/KurobaKaitou/minicoze/backend/infra/orm/impl/postgres"
	"gorm.io/gorm"
)

type AppDependencies struct {
	DB       *gorm.DB
	CacheCli cache.Cmdable
	IDGenSVC idgen.IDGenerator
}

func Init(ctx context.Context) (*AppDependencies, error) {
	deps := &AppDependencies{}
	var err error
	deps.DB, err = postgres.New()
	if err != nil {
		return nil, fmt.Errorf("init db failed, err=%w", err)
	}

	deps.CacheCli = redis.New()

	deps.IDGenSVC, err = idgen.New(deps.CacheCli)
	if err != nil {
		return nil, fmt.Errorf("init id gen svc failed, err=%w", err)
	}
	return deps, nil
}
