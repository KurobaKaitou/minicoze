package service

import (
	"context"
	"io"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
)

type CreateKnowledgeParams struct {
	SpaceID     int64
	Name        string
	Description string
	IconURI     string
	FormatType  int32
}

type UpdateKnowledgeParams struct {
	KnowledgeID int64
	Name        *string
	Description *string
	IconURI     *string
	Status      *int32
}

type CreateDocumentParams struct {
	KnowledgeID     int64
	Name            string
	FileExtension   string
	SourceType      int32
	URI             string
	CustomContent   string
	ParsingStrategy *entity.ParsingStrategy
	ChunkStrategy   *entity.ChunkStrategy
}
type UpdateDocumentParams struct {
	DocumentID int64
	Name       *string
}

type UploadResult struct {
	URI           string
	Size          int64
	FileExtension string
}

type DebugRetrieveParams struct {
	KnowledgeID int64
	Query       string
	TopK        int32
	Routes      []string
}

type ResegmentParams struct {
	KnowledgeID     int64
	DocumentIDs     []int64
	ChunkStrategy   *entity.ChunkStrategy
	ParsingStrategy *entity.ParsingStrategy
}

type RetrieveHit struct {
	SliceID        int64
	DocumentID     int64
	Score          float32
	ContentPreview string
	Content        string
}

type DebugRetrieveResult struct {
	Query     string
	TopK      int32
	Routes    map[string][]*RetrieveHit // key = dense / sparse / bm25 / rerank（rerank 只在 Reranker 可用时出现）
	Fused     []*RetrieveHit            // RRF 融合后的结果（分值是融合分归一化后的 0~1）
	TimingsMs map[string]int64
	Overlap   map[string]int32
}

type CreateSliceParams struct {
	DocumentID  int64
	Content     string
	HeadingPath string
	UserID      int64
}
type UpdateSliceParams struct {
	SliceID     int64
	Content     string
	HeadingPath string
	UserID      int64
}

type KnowledgeService interface {
	CreateKnowledge(ctx context.Context, params CreateKnowledgeParams, userID int64) (*entity.Knowledge, error)

	GetKnowledge(ctx context.Context, knowledgeID int64) (*entity.Knowledge, error)

	ListKnowledge(ctx context.Context, spaceID int64, keyword string) ([]*entity.Knowledge, error)

	UpdateKnowledge(ctx context.Context, params UpdateKnowledgeParams, userID int64) (*entity.Knowledge, error)

	DeleteKnowledge(ctx context.Context, knowledgeID int64, userID int64) error

	CreateDocument(ctx context.Context, params CreateDocumentParams, userID int64) (*entity.Document, error)

	GetDocument(ctx context.Context, documentID int64) (*entity.Document, error)

	ListDocument(ctx context.Context, knowledgeID int64, keyword string, page, size int) ([]*entity.Document, int64, error)

	UpdateDocument(ctx context.Context, params UpdateDocumentParams, userID int64) (*entity.Document, error)

	DeleteDocument(ctx context.Context, documentID, userID int64) error

	UploadDocumentFile(ctx context.Context, knowledgeID, userID int64, fileName string, r io.Reader, size int64) (*UploadResult, error)

	ListSlice(ctx context.Context, documentID int64, page, size int) ([]*entity.Slice, int64, error)

	HandleMessage(ctx context.Context, body []byte) error

	RunCompensator(ctx context.Context, interval time.Duration)

	DebugRetrieve(ctx context.Context, params DebugRetrieveParams) (*DebugRetrieveResult, error)

	ResegmentDocuments(ctx context.Context, params ResegmentParams, userID int64) ([]int64, error)

	RetrieveForChat(ctx context.Context, params ChatRetrieveParams) (*ChatRetrieveResult, error)

	CreateSlice(ctx context.Context, params CreateSliceParams) (*entity.Slice, error)

	UpdateSlice(ctx context.Context, params UpdateSliceParams) (*entity.Slice, error)

	DeleteSlice(ctx context.Context, sliceID, userID int64) error

	GetSlice(ctx context.Context, sliceID int64) (*entity.Slice, error)

	GetDocumentReview(ctx context.Context, documentID int64) (*DocumentReviewResult, error)

	ConfirmDocumentReview(ctx context.Context, params ConfirmReviewParams) (int, error)
}
