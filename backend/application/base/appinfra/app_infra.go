package appinfra

import (
	"context"
	"fmt"
	"os"

	"github.com/KurobaKaitou/minicoze/backend/infra/cache"
	"github.com/KurobaKaitou/minicoze/backend/infra/cache/impl/redis"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen/impl/idgen"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser/impl/curl"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser/impl/openapi"
	"github.com/KurobaKaitou/minicoze/backend/infra/orm/impl/postgres"
	"github.com/KurobaKaitou/minicoze/backend/pkg/secret"
	"gorm.io/gorm"
)

type AppDependencies struct {
	DB             *gorm.DB
	CacheCli       cache.Cmdable
	IDGenSVC       idgen.IDGenerator
	Enc            secret.Encryptor
	Parser         oparser.Parser
	Executor       oparser.Executor
	SessionHMACKey []byte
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
	msk := os.Getenv("MINICOZE_SESSION_HMAC_KEY")
	if msk == "" {
		return nil, fmt.Errorf("MINICOZE_SESSION_HMAC_KEY environment variable not set")
	}
	deps.SessionHMACKey = []byte(msk)
	deps.Enc, err = secret.New()
	if err != nil {
		return nil, fmt.Errorf("init encryptor failed, err=%w", err)
	}
	deps.Parser = oparser.New(openapi.New(), curl.New())
	deps.Executor = oparser.NewExecutor()
	return deps, nil
}
