package service

import (
	"context"
	"fmt"
	"sort"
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
	routeBM25  = "bm25"

	rrfk = 60
)

type routeHit struct {
	sliceID int64
	score   float64
}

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

	useDense, useBM25 := wantedRoutes(params.Routes)

	result := &DebugRetrieveResult{
		Query:     query,
		TopK:      int32(topK),
		Routes:    make(map[string][]*RetrieveHit, 2),
		Fused:     make([]*RetrieveHit, 0),
		TimingsMs: make(map[string]int64, 4),
		Overlap:   make(map[string]int32, 3),
	}

	perRoute := make(map[string][]routeHit, 2)
	if useDense {
		hits, cost, err := s.retrieveDense(ctx, params.KnowledgeID, query, topK)
		result.TimingsMs[routeDense] = cost
		if err != nil {
			return nil, err
		}
		perRoute[routeDense] = hits
	}
	if useBM25 {
		hits, cost, err := s.retrieveBM25(ctx, params.KnowledgeID, query, topK)
		result.TimingsMs[routeBM25] = cost
		if err != nil {
			return nil, err
		}
		perRoute[routeBM25] = hits
	}

	sliceIDs := make([]int64, 0, len(perRoute[routeDense])+len(perRoute[routeBM25]))
	seen := make(map[int64]struct{}, cap(sliceIDs))
	for _, hits := range perRoute {
		for _, hit := range hits {
			if _, ok := seen[hit.sliceID]; ok {
				continue
			}
			seen[hit.sliceID] = struct{}{}
			sliceIDs = append(sliceIDs, hit.sliceID)
		}
	}
	sliceByID := make(map[int64]*entity.Slice, len(sliceIDs))
	if len(sliceIDs) > 0 {
		sliceDOs, err := s.SliceRepo.ListByIDs(ctx, sliceIDs)
		if err != nil {
			return nil, fmt.Errorf("load slices from pg failed,err=%w", err)
		}
		sliceByID = slices.ToMap(sliceDOs, func(sliceDO *entity.Slice) (int64, *entity.Slice) {
			return sliceDO.ID, sliceDO
		})
	}

	result.Routes[routeDense] = buildRouteHits(perRoute[routeDense], sliceByID, contentPreviewRunes)
	result.Routes[routeBM25] = buildRouteHits(perRoute[routeBM25], sliceByID, contentPreviewRunes)

	// RRF 整合
	rrfStart := time.Now()
	fusedIDs, rrfScores := rrfFuse(perRoute, rrfk)
	result.TimingsMs["rrf"] = time.Since(rrfStart).Milliseconds()
	result.Fused = buildFusedHits(fusedIDs, rrfScores, sliceByID, topK, contentPreviewRunes)

	result.Overlap = overlapOf(perRoute[routeDense], perRoute[routeBM25])

	return result, nil
}

func (s *serviceImpl) retrieveDense(ctx context.Context, knowledgeID int64, query string, topK int) ([]routeHit, int64, error) {
	start := time.Now()
	vectors, err := s.Embedder.EmbedTexts(ctx, []string{query})
	if err != nil {
		return nil, 0, fmt.Errorf("embed query failed,err=%w", err)
	}
	if len(vectors) != 1 {
		return nil, 0, fmt.Errorf("embed query returned %d vectors, want 1", len(vectors))
	}
	hits, err := s.VectorStore.Search(ctx, milvusCollection(knowledgeID), vectors[0], topK)
	if err != nil {
		return nil, 0, fmt.Errorf("milvus search failed, err=%w", err)
	}
	out := make([]routeHit, 0, len(hits))
	for _, hit := range hits {
		out = append(out, routeHit{sliceID: hit.SliceID, score: float64(hit.Score)})
	}
	return out, time.Since(start).Milliseconds(), nil
}

func (s *serviceImpl) retrieveBM25(ctx context.Context, knowledgeID int64, query string, topK int) ([]routeHit, int64, error) {
	if s.TextStore == nil {
		return nil, 0, fmt.Errorf("es client is not configured")
	}
	start := time.Now()

	hits, err := s.TextStore.Search(ctx, esIndexName(knowledgeID), query, topK, 0)
	if err != nil {
		return nil, 0, fmt.Errorf("es search failed,err=%w", err)
	}
	out := make([]routeHit, 0, len(hits))
	for _, hit := range hits {
		out = append(out, routeHit{sliceID: hit.ID, score: hit.Score})
	}
	return out, time.Since(start).Milliseconds(), nil
}

func wantedRoutes(routes []string) (dense, bm25 bool) {
	if len(routes) == 0 {
		return true, true
	}
	for _, route := range routes {
		switch strings.ToLower(strings.TrimSpace(route)) {
		case routeDense:
			dense = true
		case routeBM25:
			bm25 = true
		}
	}
	if !dense && !bm25 {
		return true, true
	}
	return dense, bm25
}

func buildRouteHits(hits []routeHit, sliceByID map[int64]*entity.Slice, previewRunes int) []*RetrieveHit {
	base := 0.0
	if len(hits) > 0 {
		base = hits[0].score
	}
	out := make([]*RetrieveHit, 0, len(hits))
	for _, hit := range hits {
		sliceDO, ok := sliceByID[hit.sliceID]
		if !ok {
			continue
		}
		out = append(out, &RetrieveHit{
			SliceID:        hit.sliceID,
			DocumentID:     sliceDO.DocumentID,
			Score:          float32(normalizeScore(hit.score, base)),
			ContentPreview: previewOf(sliceDO.Content, previewRunes),
			Content:        sliceDO.Content,
		})
	}
	return out
}

func buildFusedHits(ids []int64, scores map[int64]float64, sliceByID map[int64]*entity.Slice, topK int, previewRunes int) []*RetrieveHit {
	base := 0.0
	for _, id := range ids {
		if _, ok := sliceByID[id]; ok {
			base = scores[id]
			break
		}
	}
	out := make([]*RetrieveHit, 0, topK)
	for _, id := range ids {
		if len(out) >= topK {
			break
		}
		sliceDO, ok := sliceByID[id]
		if !ok {
			continue
		}
		out = append(out, &RetrieveHit{
			SliceID:        id,
			DocumentID:     sliceDO.DocumentID,
			Score:          float32(normalizeScore(scores[id], base)),
			ContentPreview: previewOf(sliceDO.Content, previewRunes),
			Content:        sliceDO.Content,
		})
	}
	return out
}

func rrfFuse(perRoute map[string][]routeHit, k int) ([]int64, map[int64]float64) {
	scores := make(map[int64]float64)
	for _, hits := range perRoute {
		for i, hit := range hits {
			scores[hit.sliceID] += 1.0 / float64(k+i+1)
		}
	}
	ids := make([]int64, 0, len(scores))
	for id := range scores {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(a, b int) bool {
		if scores[ids[a]] == scores[ids[b]] {
			return ids[a] < ids[b]
		}
		return scores[ids[a]] > scores[ids[b]]
	})
	return ids, scores
}

// overlapOf 两路重叠度：交集 / 只有 dense / 只有 bm25。
// "只有 bm25" 的条数很能说明问题：那通常是字面匹配到的（专有名词、版本号），语义路捞不到。
func overlapOf(dense, bm25 []routeHit) map[string]int32 {
	denseSet := make(map[int64]struct{}, len(dense))
	for _, h := range dense {
		denseSet[h.sliceID] = struct{}{}
	}
	bm25Set := make(map[int64]struct{}, len(bm25))
	for _, h := range bm25 {
		bm25Set[h.sliceID] = struct{}{}
	}
	var both, bm25Only int32
	for id := range bm25Set {
		if _, ok := denseSet[id]; ok {
			both++
		} else {
			bm25Only++
		}
	}
	return map[string]int32{
		"dense_bm25": both,
		"dense_only": int32(len(denseSet)) - both,
		"bm25_only":  bm25Only,
	}

}

// normalizeScore 按首条归一化；base <= 0 时原样返回（防零除）
func normalizeScore(score, base float64) float64 {
	if base <= 0 {
		return score
	}
	return score / base
}

func previewOf(s string, n int) string {
	s = strings.TrimSpace(strings.ReplaceAll(s, "\n", " "))
	runes := []rune(s)
	if len(runes) <= n {
		return s
	}
	return string(runes[:n]) + "..."
}
