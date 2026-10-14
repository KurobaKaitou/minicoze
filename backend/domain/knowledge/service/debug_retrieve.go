package service

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

const (
	defaultDebugTopK = 10
	maxDebugTopK     = 50

	contentPreviewRunes = 120

	routeDense = "dense"
)

func (s *serviceImpl) DebugRetrieve(ctx context.Context, params DebugRetrieveParams) (*DebugRetrieveResult, error) {
	query := strings.TrimSpace(params.Query)
	if query == "" {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "query is required"))
	}
	if params.KnowledgeID <= 0 {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "knowledge id is required"))
	}
	topK := int(params.TopK)
	if topK <= 0 {
		topK = defaultDebugTopK
	}
	if topK > maxDebugTopK {
		topK = maxDebugTopK
	}
	result := &DebugRetrieveResult{
		Query:     query,
		TopK:      int32(topK),
		Routes:    make(map[string][]*RetrieveHit, 1),
		Fused:     make([]*RetrieveHit, 0),
		TimingsMs: make(map[string]int64, 2),
	}

	embedStart := time.Now()
	vectors, err := s.Embedder.EmbedTexts(ctx, []string{query})
	if err != nil {
		return nil, fmt.Errorf("embed query failed,err=%w", err)
	}
	result.TimingsMs["embed"] = time.Since(embedStart).Milliseconds()
	if len(vectors) != 1 {
		return nil, fmt.Errorf("embed query returned %d vectors, want 1", len(vectors))
	}

	searchStart := time.Now()
	hits, err := s.VectorStore.Search(ctx, milvusCollection(params.KnowledgeID), vectors[0], topK)
	if err != nil {
		return nil, fmt.Errorf("milvus search failed, err=%w", err)
	}
	result.TimingsMs[routeDense] = time.Since(searchStart).Milliseconds()

	if len(hits) == 0 {
		result.Routes[routeDense] = make([]*RetrieveHit, 0)
		return result, nil
	}

	sliceIDs := make([]int64, 0, len(hits))
	for _, h := range hits {
		sliceIDs = append(sliceIDs, h.SliceID)
	}
	sliceDOs, err := s.SliceRepo.ListByIDs(ctx, sliceIDs)
	if err != nil {
		return nil, fmt.Errorf("load slices from pg failed, err=%w", err)
	}
	contentByID := slices.ToMap(sliceDOs, func(sliceDO *entity.Slice) (int64, string) {
		return sliceDO.ID, sliceDO.Content
	})
	routeHits := make([]*RetrieveHit, 0, len(hits))
	for _, h := range hits {
		routeHits = append(routeHits, &RetrieveHit{
			SliceID:        h.SliceID,
			DocumentID:     h.DocumentID,
			Score:          h.Score,
			ContentPreview: previewOf(contentByID[h.SliceID], contentPreviewRunes),
			Content:        contentByID[h.SliceID],
		})
	}
	result.Routes[routeDense] = routeHits
	result.Fused = routeHits
	return result, nil
}

func previewOf(s string, n int) string {
	s = strings.TrimSpace(strings.ReplaceAll(s, "\n", " "))
	runes := []rune(s)
	if len(runes) <= n {
		return s
	}
	return string(runes[:n]) + "..."
}
