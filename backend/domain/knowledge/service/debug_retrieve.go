package service

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	"github.com/KurobaKaitou/minicoze/backend/infra/milvus"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

const (
	defaultDebugTopK = 10
	maxDebugTopK     = 50

	contentPreviewRunes = 120

	routeDense  = "dense"
	routeSparse = "sparse"
	routeBM25   = "bm25"

	routeRerank = "rerank"

	rrfk = 60

	rerankPassageRunes = 600
)

var allRoutes = []string{routeDense, routeSparse, routeBM25}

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

	useDense, useSparse, useBM25 := wantedRoutes(params.Routes)

	result := &DebugRetrieveResult{
		Query:     query,
		TopK:      int32(topK),
		Routes:    make(map[string][]*RetrieveHit, 2),
		Fused:     make([]*RetrieveHit, 0),
		TimingsMs: make(map[string]int64, 4),
		Overlap:   make(map[string]int32, 3),
	}
	perRoute := make(map[string][]routeHit, 3)

	var queryDense []float32
	var querySparse milvus.SparseVector
	if useDense || useSparse {
		start := time.Now()
		hybrid, err := s.Embedder.EmbedHybrid(ctx, []string{query}, true)
		result.TimingsMs["embed"] = time.Since(start).Milliseconds()
		if err != nil {
			return nil, fmt.Errorf("embed query failed,err=%w", err)
		}
		if hybrid == nil || len(hybrid.Dense) != 1 || len(hybrid.Sparse) != 1 {
			return nil, fmt.Errorf("embed query returned malformed result")
		}
		queryDense = hybrid.Dense[0]
		querySparse = milvus.SparseVector{Positions: hybrid.Sparse[0].Indices, Values: hybrid.Sparse[0].Values}
	}

	if useDense {
		hits, cost, err := s.searchDense(ctx, params.KnowledgeID, queryDense, topK)
		result.TimingsMs[routeDense] = cost
		if err != nil {
			return nil, err
		}
		perRoute[routeDense] = hits
	}
	if useSparse {
		hits, cost, err := s.searchSparse(ctx, params.KnowledgeID, querySparse, topK)
		result.TimingsMs[routeSparse] = cost
		if err != nil {
			return nil, err
		}
		perRoute[routeSparse] = hits
	}
	if useBM25 {
		hits, cost, err := s.searchBM25(ctx, params.KnowledgeID, query, topK)
		result.TimingsMs[routeBM25] = cost
		if err != nil {
			return nil, err
		}
		perRoute[routeBM25] = hits
	}

	sliceIDs := make([]int64, 0, len(perRoute[routeDense])+len(perRoute[routeSparse])+len(perRoute[routeBM25]))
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

	for _, name := range allRoutes {
		result.Routes[name] = buildRouteHits(perRoute[name], sliceByID, contentPreviewRunes)
	}

	// RRF 整合
	rrfStart := time.Now()
	fusedIDs, rrfScores := rrfFuse(perRoute, rrfk)
	result.TimingsMs["rrf"] = time.Since(rrfStart).Milliseconds()
	result.Fused = buildFusedHits(fusedIDs, rrfScores, sliceByID, topK, contentPreviewRunes)

	if s.Reranker != nil {
		rerankStart := time.Now()
		result.Routes[routeRerank] = s.rerankTopHits(ctx, query, result.Fused)
		result.TimingsMs[routeRerank] = time.Since(rerankStart).Milliseconds()
	}

	result.Overlap = overlapOf(perRoute)

	return result, nil
}

func (s *serviceImpl) searchDense(ctx context.Context, knowledgeID int64, dense []float32, topK int) ([]routeHit, int64, error) {
	if len(dense) == 0 {
		return nil, 0, fmt.Errorf("dense route: empty query vector")
	}
	start := time.Now()
	hits, err := s.VectorStore.Search(ctx, milvusCollection(knowledgeID), dense, topK)
	if err != nil {
		return nil, 0, fmt.Errorf("milvus search failed,err=%w", err)
	}
	out := make([]routeHit, 0, len(hits))
	for _, hit := range hits {
		out = append(out, routeHit{sliceID: hit.SliceID, score: float64(hit.Score)})
	}
	return out, time.Since(start).Milliseconds(), nil
}

func (s *serviceImpl) searchSparse(ctx context.Context, knowledgeID int64, sparse milvus.SparseVector, topK int) ([]routeHit, int64, error) {
	if len(sparse.Positions) == 0 {
		return nil, 0, nil
	}
	start := time.Now()
	hits, err := s.VectorStore.SearchSparse(ctx, milvusCollection(knowledgeID), sparse, topK)
	if err != nil {
		return nil, 0, fmt.Errorf("milvus search failed,err=%w", err)
	}
	out := make([]routeHit, 0, len(hits))
	for _, hit := range hits {
		out = append(out, routeHit{sliceID: hit.SliceID, score: float64(hit.Score)})
	}
	return out, time.Since(start).Milliseconds(), nil
}

func (s *serviceImpl) searchBM25(ctx context.Context, knowledgeID int64, query string, topK int) ([]routeHit, int64, error) {
	if s.TextStore == nil {
		return nil, 0, fmt.Errorf("es client is not configured")
	}
	start := time.Now()
	hits, err := s.TextStore.Search(ctx, esIndexName(knowledgeID), query, topK, 0)
	if err != nil {
		return nil, 0, fmt.Errorf("milvus search failed,err=%w", err)
	}
	out := make([]routeHit, 0, len(hits))
	for _, hit := range hits {
		out = append(out, routeHit{sliceID: hit.ID, score: hit.Score})
	}
	return out, time.Since(start).Milliseconds(), nil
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

func (s *serviceImpl) rerankTopHits(ctx context.Context, query string, hits []*RetrieveHit) []*RetrieveHit {
	if len(hits) == 0 {
		return []*RetrieveHit{}
	}
	texts := make([]string, len(hits))
	for i, hit := range hits {
		texts[i] = truncateRunes(hit.Content, rerankPassageRunes)
	}
	rr, err := s.Reranker.Rerank(ctx, query, texts)
	if err != nil {
		logs.CtxWarnf(ctx, "[knowledge] debug rerank failed,err=%w", err)
		return []*RetrieveHit{}
	}
	if len(rr.Scores) != len(hits) {
		logs.CtxWarnf(ctx, "[knowledge] debug rerank score count mismatch, want %d, got %d", len(hits), len(rr.Scores))
		return []*RetrieveHit{}
	}
	out := make([]*RetrieveHit, 0, len(hits))
	for i, hit := range hits {
		out = append(out, &RetrieveHit{
			SliceID:        hit.SliceID,
			DocumentID:     hit.DocumentID,
			Score:          rr.Scores[i],
			ContentPreview: hit.ContentPreview,
			Content:        hit.Content,
		})
	}

	sort.SliceStable(out, func(a, b int) bool {
		if out[a].Score == out[b].Score {
			return out[a].SliceID < out[b].SliceID
		}
		return out[a].Score > out[b].Score
	})
	return out
}

func wantedRoutes(routes []string) (dense, sparse, bm25 bool) {
	if len(routes) == 0 {
		return true, true, true
	}
	for _, route := range routes {
		switch strings.ToLower(strings.TrimSpace(route)) {
		case routeDense:
			dense = true
		case routeSparse:
			sparse = true
		case routeBM25:
			bm25 = true
		}
	}
	if !dense && !sparse && !bm25 {
		return true, true, true
	}
	return dense, sparse, bm25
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

// overlapOf 重叠度：三路两两交集 + 单路独占 + 三路共命中。
//
// 口径是"本次 topK 内的集合运算"，不是全库统计。`*_only` 的语义是"只被这一路命中"，
// 所以只跑 dense + bm25 两路（sparse 关掉）时，dense_only 就等于 dense 减去 bm25。
// 没跑的那一路集合为空，它相关的 key 自然是 0。
func overlapOf(perRoute map[string][]routeHit) map[string]int32 {
	in := make(map[string]map[int64]struct{}, len(allRoutes))
	for _, name := range allRoutes {
		set := make(map[int64]struct{}, len(perRoute[name]))
		for _, h := range perRoute[name] {
			set[h.sliceID] = struct{}{}
		}
		in[name] = set
	}

	countBoth := func(a, b string) (c int32) {
		for id := range in[a] {
			if _, ok := in[b][id]; ok {
				c++
			}
		}
		return c
	}
	countOnly := func(a string, others ...string) (c int32) {
		for id := range in[a] {
			hitOther := false
			for _, o := range others {
				if _, ok := in[o][id]; ok {
					hitOther = true
					break
				}
			}
			if !hitOther {
				c++
			}
		}
		return c
	}

	var allThree int32
	for id := range in[routeDense] {
		if _, ok := in[routeSparse][id]; !ok {
			continue
		}
		if _, ok := in[routeBM25][id]; ok {
			allThree++
		}
	}

	return map[string]int32{
		// 两两交集（矩阵）
		"dense_sparse": countBoth(routeDense, routeSparse),
		"dense_bm25":   countBoth(routeDense, routeBM25),
		"sparse_bm25":  countBoth(routeSparse, routeBM25),
		"all_three":    allThree,
		// 单路独占
		"dense_only":  countOnly(routeDense, routeSparse, routeBM25),
		"sparse_only": countOnly(routeSparse, routeDense, routeBM25),
		"bm25_only":   countOnly(routeBM25, routeDense, routeSparse),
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
