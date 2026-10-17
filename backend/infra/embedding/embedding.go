package embedding

import "context"

type SparseVector struct {
	Indices []uint32
	Values  []float32
}

type HybridResult struct {
	Dense  [][]float32
	Sparse []SparseVector
}

type Embedder interface {
	EmbedTexts(ctx context.Context, texts []string) ([][]float32, error)

	EmbedHybrid(ctx context.Context, texts []string, isQuery bool) (*HybridResult, error)
}
