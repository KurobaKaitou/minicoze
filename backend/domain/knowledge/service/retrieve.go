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
	defaultChatRetrieveTopK = 5
	maxChatRetrieveTopK     = 20

	defaultChatMinSparse = 0.05

	defaultChatMinRerank = 0.3
)

type ChatRetrieveParams struct {
	KnowledgeIDs []int64
	Query        string
	TopK         int32

	MinSparse *float32

	MinRerank *float32
}

type Citation struct {
	Index        int32
	SliceID      int64
	DocumentID   int64
	KnowledgeID  int64
	DocumentName string

	Score   float32
	Content string
}

type ChatRetrieveResult struct {
	Query     string
	Citations []*Citation
	Fused     []*RetrieveHit
	Overlap   map[string]int32
	TimingsMs map[string]int64
	Degraded  []int64

	Filtered  int
	MinSparse float32
	MinRerank float32

	RerankError string
}

type knowledgeRoutes struct {
	hits     map[string][]routeHit
	denseMS  int64
	sparseMS int64
	bm25MS   int64
}

func (s *serviceImpl) RetrieveForChat(ctx context.Context, params ChatRetrieveParams) (*ChatRetrieveResult, error) {
	query := strings.TrimSpace(params.Query)
	if query == "" {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("query", "query is required"))
	}
	kids := make([]int64, 0, len(params.KnowledgeIDs))
	for _, id := range params.KnowledgeIDs {
		if id > 0 {
			kids = append(kids, id)
		}
	}
	if len(kids) == 0 {
		return nil, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("query", "knowledge ids is required"))
	}
	sort.Slice(kids, func(i, j int) bool { return kids[i] < kids[j] })
	topK := int(params.TopK)
	if topK <= 0 {
		topK = defaultChatRetrieveTopK
	}
	if topK > maxChatRetrieveTopK {
		topK = maxChatRetrieveTopK
	}
	result := &ChatRetrieveResult{
		Query:     query,
		Citations: make([]*Citation, 0, topK),
		Fused:     make([]*RetrieveHit, 0, topK),
		Overlap:   make(map[string]int32, 7),
		TimingsMs: make(map[string]int64, 5),
	}

	minSparse := float32(defaultChatMinSparse)
	if params.MinSparse != nil {
		minSparse = *params.MinSparse
	}
	result.MinSparse = minSparse

	minRerank := float32(defaultChatMinRerank)
	if params.MinRerank != nil {
		minRerank = *params.MinRerank
	}
	result.MinRerank = minRerank

	// search vector: dense + sparse common use once code
	embedStart := time.Now()
	hybrid, err := s.Embedder.EmbedHybrid(ctx, []string{query}, true)
	result.TimingsMs["embed"] = time.Since(embedStart).Milliseconds()
	if err != nil {
		return nil, fmt.Errorf("embed query failed,err=%w", err)
	}
	if hybrid == nil || len(hybrid.Dense) != 1 || len(hybrid.Sparse) != 1 {
		return nil, fmt.Errorf("embed query returned malformed result")
	}
	queryDense := hybrid.Dense[0]
	querySparse := milvus.SparseVector{Positions: hybrid.Sparse[0].Indices, Values: hybrid.Sparse[0].Values}

	// recall
	perRoute := make(map[string][]routeHit, len(kids)*3)
	var denseMS, sparseMS, bm25MS int64
	for _, kid := range kids {
		routes, routeErr := s.retrieveOneKnowledge(ctx, kid, query, queryDense, querySparse, topK)
		if routeErr != nil {
			result.Degraded = append(result.Degraded, kid)
			logs.CtxWarnf(ctx, "[knowledge] retrieve for chat skip knowledge %d: %v", kid, routeErr)
			continue
		}
		for name, hits := range routes.hits {
			perRoute[fmt.Sprintf("%d:%s", kid, name)] = hits
		}
		denseMS += routes.denseMS
		sparseMS += routes.sparseMS
		bm25MS += routes.bm25MS
	}
	result.TimingsMs[routeDense] = denseMS
	result.TimingsMs[routeSparse] = sparseMS
	result.TimingsMs[routeBM25] = bm25MS
	if len(perRoute) == 0 {
		return result, nil
	}

	// RRF
	rrfStart := time.Now()
	fusedIDs, fusedScores := rrfFuse(perRoute, rrfk)
	result.TimingsMs["rrf"] = time.Since(rrfStart).Milliseconds()

	sparseScore := make(map[int64]float64)
	for name, hits := range perRoute {
		if !strings.HasSuffix(name, ":"+routeSparse) {
			continue
		}
		for _, h := range hits {
			sparseScore[h.sliceID] = h.score
		}
	}
	// from pg get content and document name
	want := fusedIDs
	if len(want) > topK {
		want = want[:topK]
	}
	sliceByID := make(map[int64]*entity.Slice, len(want))
	if len(want) > 0 {
		sliceDOs, err := s.SliceRepo.ListByIDs(ctx, want)
		if err != nil {
			return nil, fmt.Errorf("load slices from pg failed,err=%w", err)
		}
		sliceByID = slices.ToMap(sliceDOs, func(sliceDO *entity.Slice) (int64, *entity.Slice) {
			return sliceDO.ID, sliceDO
		})
	}
	docNameCache := make(map[int64]string, len(want))
	docNameOf := func(documentID int64) string {
		if name, ok := docNameCache[documentID]; ok {
			return name
		}
		name := ""
		if docDO, err := s.DocumentRepo.GetByID(ctx, documentID); err == nil && docDO != nil {
			name = docDO.Name
		}
		docNameCache[documentID] = name
		return name
	}

	// 候选
	type candidate struct {
		slice    *entity.Slice
		rrf      float64
		sparse   float64
		reranked bool
		rerank   float32
	}

	candidates := make([]*candidate, 0, len(want))
	for _, id := range want {
		sliceDO, ok := sliceByID[id]
		if !ok {
			continue
		}
		candidates = append(candidates, &candidate{slice: sliceDO, rrf: fusedScores[id], sparse: sparseScore[id]})
	}

	// rerank
	if s.Reranker != nil && len(candidates) > 0 {
		texts := make([]string, len(candidates))
		for i, c := range candidates {
			texts[i] = truncateRunes(c.slice.Content, 600)
		}

		rrStart := time.Now()
		rr, rrErr := s.Reranker.Rerank(ctx, query, texts)
		result.TimingsMs["rerank"] = time.Since(rrStart).Milliseconds()
		switch {
		case rrErr != nil:
			result.RerankError = rrErr.Error()
			logs.CtxWarnf(ctx, "[knowledge] rerank query failed,err=%v", rrErr)
		case len(rr.Scores) != len(candidates):
			result.RerankError = fmt.Sprintf("rerank score count mismatch: want %d, got %d", len(candidates), len(rr.Scores))
			logs.CtxWarnf(ctx, "[knowledge] %s,fallback to sparse gate", result.RerankError)
		default:
			for i, c := range candidates {
				c.reranked = true
				c.rerank = rr.Scores[i]
			}
			sort.SliceStable(candidates, func(a, b int) bool {
				return candidates[a].rerank > candidates[b].rerank
			})
		}
	}

	// 归一化
	base := 0.0
	for _, id := range fusedIDs {
		if _, ok := sliceByID[id]; ok {
			base = fusedScores[id]
			break
		}
	}

	for _, c := range candidates {
		var score float32
		if c.reranked {
			if minRerank > 0 && c.rerank < minRerank {
				result.Filtered++
				continue
			}
			score = c.rerank
		} else {
			if minSparse > 0 && c.sparse < float64(minSparse) {
				result.Filtered++
				continue
			}
			score = float32(normalizeScore(c.rrf, base))
		}
		result.Fused = append(result.Fused, &RetrieveHit{
			SliceID:        c.slice.ID,
			DocumentID:     c.slice.DocumentID,
			Score:          score,
			ContentPreview: previewOf(c.slice.Content, contentPreviewRunes),
			Content:        c.slice.Content,
		})
		result.Citations = append(result.Citations, &Citation{
			Index:        int32(len(result.Citations) + 1), // [1] 起
			SliceID:      c.slice.ID,
			DocumentID:   c.slice.DocumentID,
			KnowledgeID:  c.slice.KnowledgeID,
			DocumentName: docNameOf(c.slice.DocumentID),
			Score:        score,
			Content:      c.slice.Content,
		})
	}

	if len(kids) == 1 {
		single := make(map[string][]routeHit, 3)
		prefix := fmt.Sprintf("%d:", kids[0])
		for _, name := range allRoutes {
			single[name] = perRoute[prefix+name]
		}
		result.Overlap = overlapOf(single)
	}
	return result, nil
}

func (s *serviceImpl) retrieveOneKnowledge(ctx context.Context, knowledgeID int64, query string,
	dense []float32, sparse milvus.SparseVector, topK int) (*knowledgeRoutes, error) {
	out := &knowledgeRoutes{hits: make(map[string][]routeHit, 3)}

	hits, cost, err := s.searchDense(ctx, knowledgeID, dense, topK)
	if err != nil {
		return nil, err
	}
	out.hits[routeDense], out.denseMS = hits, cost

	hits, cost, err = s.searchSparse(ctx, knowledgeID, sparse, topK)
	if err != nil {
		return nil, err
	}
	out.hits[routeSparse], out.sparseMS = hits, cost

	hits, cost, err = s.searchBM25(ctx, knowledgeID, query, topK)
	if err != nil {
		return nil, err
	}
	out.hits[routeBM25], out.bm25MS = hits, cost

	return out, nil
}

func truncateRunes(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n])
}
