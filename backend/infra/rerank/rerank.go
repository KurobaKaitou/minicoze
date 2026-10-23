package rerank

import "context"

type Result struct {
	Scores []float32
	CostMS int64
}

type Reranker interface {
	Rerank(ctx context.Context, query string, passages []string) (*Result, error)
}
