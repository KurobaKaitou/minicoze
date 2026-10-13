package milvus

import "context"

type SparseVector struct {
	Positions []uint32
	Values    []float32
}

type Row struct {
	SliceID    int64
	DocumentID int64
	Content    string
	Dense      []float32
	Sparse     *SparseVector
}

type Hit struct {
	SliceID    int64
	DocumentID int64
	Score      float32
}

type VectorStore interface {
	// EnsureCollection 幂等：不存在就建（含索引）并 load；已存在直接返回。
	EnsureCollection(ctx context.Context, collection string, dim int) error

	// Upsert 按主键写/覆盖，天然幂等（重切重投都会走到这里）
	Upsert(ctx context.Context, collection string, rows []Row) error

	// DeleteByExpr 按表达式删。M3 只用一种表达式：`document_id in [1,2,3]`
	DeleteByExpr(ctx context.Context, collection string, expr string) error

	// Search 只查 dense 路（M3）；M5 会加 sparse 路
	Search(ctx context.Context, collection string, dense []float32, topK int) ([]Hit, error)

	// DropCollection 删整库副本（删知识库时用）。不存在视为成功（幂等）
	DropCollection(ctx context.Context, collection string) error
}
