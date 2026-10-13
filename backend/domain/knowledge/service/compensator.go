package service

import (
	"context"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/types/consts"
	"github.com/cloudwego/hertz/pkg/common/json"
)

// ListStaleLimit 每轮补偿扫描最多重投多少条
const ListStaleLimit = 100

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
		logs.CtxWarnf(ctx, "[knowledge] compensator: re-emit index_document, doc=%d status=%d updated_at=%d",
			doc.ID, doc.Status, doc.UpdatedAt)
	}
}
