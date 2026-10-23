package knowledge

import (
	"context"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/repository"
	knowledgeService "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/document/parser"
	"github.com/KurobaKaitou/minicoze/backend/infra/embedding"
	"github.com/KurobaKaitou/minicoze/backend/infra/es"
	"github.com/KurobaKaitou/minicoze/backend/infra/eventbus"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/infra/milvus"
	"github.com/KurobaKaitou/minicoze/backend/infra/rerank"
	"github.com/KurobaKaitou/minicoze/backend/infra/storage"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/types/consts"
	"gorm.io/gorm"
)

const (
	// consumeRetryInterval 消费循环退出后重试的间隔。
	// NSQ 没起来时 ConnectToNSQD 是**立刻报错**（不是阻塞重试），自己不兜一层的话，
	// 表现就是「消息永远不消费」，而且只有启动时一行 error 日志 —— 很难查。
	consumeRetryInterval = 5 * time.Second

	// compensatorInterval 补偿扫描间隔（D17）
	compensatorInterval = time.Minute
)

func InitService(ctx context.Context, db *gorm.DB, storage storage.Storage, idGen idgen.IDGenerator,
	producer eventbus.Producer, consumer eventbus.Consumer, docParser parser.Manager, embedder embedding.Embedder, vectorStore milvus.VectorStore,
	textStore es.Client, reranker rerank.Reranker, userSVC userService.UserService) (*ApplicationService, knowledgeService.KnowledgeService) {
	domainSVC := knowledgeService.NewKnowledgeDomain(ctx, &knowledgeService.Components{
		KnowledgeRepo: repository.NewKnowledgeRepo(db),
		DocumentRepo:  repository.NewDocumentRepo(db),
		SliceRepo:     repository.NewSliceRepo(db),
		ReviewRepo:    repository.NewReviewRepo(db),
		Storage:       storage,
		IDGen:         idGen,
		Producer:      producer,
		DocParser:     docParser,
		Embedder:      embedder,
		VectorStore:   vectorStore,
		TextStore:     textStore,
		Reranker:      reranker,
	})
	ApplicationSVC.DomainSVC = domainSVC
	ApplicationSVC.UserSVC = userSVC

	startWorkers(ctx, consumer, domainSVC)
	return ApplicationSVC, domainSVC
}

// startWorkers 启动知识库域的后台任务：事件消费 + 补偿扫描。
// 两个 goroutine 都挂在 ctx 上，进程退出（ctx 取消）时各自收尾。
func startWorkers(ctx context.Context, consumer eventbus.Consumer, domainSVC knowledgeService.KnowledgeService) {
	// 事件消费：一个 topic 一个 channel，channel 名 = cg_knowledge
	go func() {
		for {
			if err := consumer.Consume(ctx, consts.MQTopicKnowledge, consts.MQConsumeGroupKnowledge, domainSVC.HandleMessage); err != nil {
				logs.CtxErrorf(ctx, "[knowledge] consume loop exited, retry in %s: %v", consumeRetryInterval, err)
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(consumeRetryInterval):
			}
		}
	}()

	// 补偿扫描：兜住「消息丢了 / worker 卡死」
	go domainSVC.RunCompensator(ctx, compensatorInterval)
}
