package service

import (
	"context"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/types/consts"
	"github.com/cloudwego/hertz/pkg/common/json"
)

// ListStaleLimit 每轮补偿扫描最多重投多少条（别一次把队列打爆）
const ListStaleLimit = 100

// RunCompensator 补偿扫描（PLAN.md 决策 D17）：拿 PG 当任务队列，兜住「消息丢了 / 处理卡死」。
//
// 为什么必须有它：
//   - 投递是同步的：投递失败时数据已经落库，那条事件永远不会有人再发
//   - worker 中途被杀：文档会永远卡在 status=4
//   - NSQ 没有死信队列：超过 MaxAttempts(5) 的消息被**静默丢弃**
//
// 为什么安全：消费端幂等（I1 的 CAS + I3 的先软删再插），重复投递只多浪费一点算力。
func (s *serviceImpl) RunCompensator(ctx context.Context, interval time.Duration) {
	if interval <= 0 {
		interval = time.Minute
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	logs.CtxInfof(ctx, "[knowledge] compensator started, interval=%s stale=%s", interval, staleProcessingAfter)
	for {
		select {
		case <-ctx.Done():
			logs.CtxInfof(ctx, "[knowledge] compensator stopped")
			return
		case <-ticker.C:
			s.compensateOnce(ctx)
		}
	}
}

func (s *serviceImpl) compensateOnce(ctx context.Context) {
	staleBefore := time.Now().Add(-staleProcessingAfter).UnixMilli()

	docs, err := s.DocumentRepo.ListStale(ctx, staleBefore, ListStaleLimit)
	if err != nil {
		logs.CtxErrorf(ctx, "[knowledge] compensator: list stale documents failed: %v", err)
		return
	}
	for _, doc := range docs {
		body, err := json.Marshal(entity.NewIndexDocumentEvent(doc.KnowledgeID, doc))
		if err != nil {
			continue
		}
		if err := s.Producer.Send(ctx, consts.MQTopicKnowledge, body); err != nil {
			logs.CtxErrorf(ctx, "[knowledge] compensator: re-emit index_document for doc %d failed: %v", doc.ID, err)
			continue
		}
		// status=0 上传中：多半是投递时 NSQ 不在
		// status=4 分片中：worker 死了，租约过期会被 CAS 放行重跑
		logs.CtxWarnf(ctx, "[knowledge] compensator: re-emit index_document, doc=%d status=%d updated_at=%d",
			doc.ID, doc.Status, doc.UpdatedAt)
	}

	// ⚠️ 删知识库的补偿（drop_knowledge）留到 M3 一起做：
	// ① M2 的删除只改 deleted_at，没有把 knowledge.status 置 2，拿不到可靠的筛选条件；
	// ② M2 也没有 collection/index 要清。M3 接 Milvus 时补 ListDroppedNeedingCleanup。
}