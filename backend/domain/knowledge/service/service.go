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
	Routes    map[string][]*RetrieveHit // key = "dense"（M5 加 "sparse" / "bm25"）
	Fused     []*RetrieveHit            // M3 = dense 原样；M5 = RRF 融合
	TimingsMs map[string]int64
	Overlap   map[string]int32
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

	// RetrieveForChat 对话侧检索：三路 + RRF，支持多知识库（逐库召回 → 3×N ranker 融合）。
	// 返回带编号的 citations（Index 从 1 起，直接对应 LLM 写的 [n]）。
	RetrieveForChat(ctx context.Context, params ChatRetrieveParams) (*ChatRetrieveResult, error)
}
