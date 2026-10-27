package appinfra

import (
	"context"
	"fmt"
	"os"

	"github.com/KurobaKaitou/minicoze/backend/infra/cache"
	"github.com/KurobaKaitou/minicoze/backend/infra/cache/impl/redis"
	"github.com/KurobaKaitou/minicoze/backend/infra/document/parser"
	"github.com/KurobaKaitou/minicoze/backend/infra/document/parser/impl/builtin"
	"github.com/KurobaKaitou/minicoze/backend/infra/document/parser/impl/mineru"
	"github.com/KurobaKaitou/minicoze/backend/infra/embedding"
	embeddinghttp "github.com/KurobaKaitou/minicoze/backend/infra/embedding/impl/http"
	"github.com/KurobaKaitou/minicoze/backend/infra/es"
	"github.com/KurobaKaitou/minicoze/backend/infra/es/impl/elasticsearch"
	"github.com/KurobaKaitou/minicoze/backend/infra/eventbus"
	"github.com/KurobaKaitou/minicoze/backend/infra/eventbus/impl/nsq"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen/impl/idgen"
	"github.com/KurobaKaitou/minicoze/backend/infra/milvus"
	milvusclient "github.com/KurobaKaitou/minicoze/backend/infra/milvus/impl/client"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser/impl/curl"
	"github.com/KurobaKaitou/minicoze/backend/infra/oparser/impl/openapi"
	"github.com/KurobaKaitou/minicoze/backend/infra/orm/impl/postgres"
	"github.com/KurobaKaitou/minicoze/backend/infra/rerank"
	rerankhttp "github.com/KurobaKaitou/minicoze/backend/infra/rerank/impl/http"
	"github.com/KurobaKaitou/minicoze/backend/infra/storage"
	"github.com/KurobaKaitou/minicoze/backend/infra/storage/impl/minio"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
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
	Storage        storage.Storage
	Producer       eventbus.Producer
	DocParser      parser.Manager
	Consumer       eventbus.Consumer
	Embedder       embedding.Embedder
	VectorStore    milvus.VectorStore
	ESClient       es.Client
	Reranker       rerank.Reranker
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

	deps.Storage, err = minio.New()
	if err != nil {
		return nil, fmt.Errorf("init storage failed, err=%w", err)
	}
	deps.Producer, err = nsq.NewProducer()
	if err != nil {
		return nil, fmt.Errorf("init nsq producer failed, err=%w", err)
	}
	deps.DocParser = parser.NewManager(builtin.New(), mineru.New(""))
	deps.Consumer = nsq.NewConsumer()

	deps.Embedder, err = embeddinghttp.New()
	if err != nil {
		return nil, fmt.Errorf("init embedding failed, err=%w", err)
	}
	deps.VectorStore, err = milvusclient.New(ctx)
	if err != nil {
		return nil, fmt.Errorf("init milvus storage failed, err=%w", err)
	}
	deps.ESClient, err = elasticsearch.New(ctx)
	if err != nil {
		return nil, fmt.Errorf("init elasticsearch failed, err=%w", err)
	}
	deps.Reranker, err = rerankhttp.New()
	if err != nil {
		logs.CtxWarnf(ctx, "[knowledge] rerank client init failed, fallback to sparse gate: %v", err)
		deps.Reranker = nil
	}
	return deps, nil
}
