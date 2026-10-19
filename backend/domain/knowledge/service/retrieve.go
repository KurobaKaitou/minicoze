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
)

type ChatRetrieveParams struct {
	KnowledgeIDs []int64
	Query        string
	TopK         int32

	MinSparse *float32
}

type Citation struct {
	Index        int32
	SliceID      int64
	DocumentID   int64
	KnowledgeID  int64
	DocumentName string
	Score        float32
	Content      string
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

	// 归一化
	base := 0.0
	for _, id := range fusedIDs {
		if _, ok := sliceByID[id]; ok {
			base = fusedScores[id]
			break
		}
	}
	for _, id := range want {
		sliceDO, ok := sliceByID[id]
		if !ok {
			continue
		}

		if minSparse > 0 && sparseScore[id] < float64(minSparse) {
			result.Filtered++
			continue
		}
		normalized := float32(normalizeScore(fusedScores[id], base))
		result.Fused = append(result.Fused, &RetrieveHit{
			SliceID:        id,
			DocumentID:     sliceDO.DocumentID,
			Score:          normalized,
			ContentPreview: previewOf(sliceDO.Content, contentPreviewRunes),
			Content:        sliceDO.Content,
		})
		result.Citations = append(result.Citations, &Citation{
			Index:        int32(len(result.Citations) + 1), // [1] 起
			SliceID:      id,
			DocumentID:   sliceDO.DocumentID,
			KnowledgeID:  sliceDO.KnowledgeID,
			DocumentName: docNameOf(sliceDO.DocumentID),
			Score:        normalized,
			Content:      sliceDO.Content,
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
