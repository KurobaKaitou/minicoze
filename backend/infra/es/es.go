package es

import "context"

type Client interface {
	EnsureIndex(ctx context.Context, index string) error

	IndexDocs(ctx context.Context, index string, docs []Doc) error

	DeleteByIDs(ctx context.Context, index string, ids []int64) error

	Search(ctx context.Context, index string, query string, topK int, minScore float64) ([]Hit, error)

	DropIndex(ctx context.Context, index string) error
}

type Doc struct {
	ID, CreatorID int64
	TextContent   string
}

type Hit struct {
	ID    int64
	Score float64
}
