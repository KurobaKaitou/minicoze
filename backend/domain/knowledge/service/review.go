package service

import (
	"bytes"
	"context"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/internal/splitter"
	"github.com/KurobaKaitou/minicoze/backend/pkg/envkey"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/cloudwego/hertz/pkg/common/json"
)

type PreSliceJSON struct {
	Version       int             `json:"version"`
	Engine        string          `json:"engine"`
	MarkdownChars int             `json:"markdown_chars"`
	CreatedAt     int64           `json:"created_at"`
	Slices        []PreSliceEntry `json:"slices"`
}

type PreSliceEntry struct {
	Seq            float64 `json:"seq"`
	HeadingPath    string  `json:"heading_path"`
	ContextSummary string  `json:"context_summary"`
	Content        string  `json:"content"`
}

type DocumentReviewResult struct {
	DocumentID    int64
	Status        entity.ReviewStatus
	Engine        string
	MarkdownChars int
	Slices        []PreSliceEntry
}

func reviewObjectKey(docDO *entity.Document) string {
	return fmt.Sprintf("knowledge/%d/document/%d/review.json", docDO.KnowledgeID, docDO.ID)
}

func (s *serviceImpl) savePreSlices(ctx context.Context, docDO *entity.Document, engine, markdown string, chunks []*splitter.Chunk) error {
	payload := &PreSliceJSON{
		Version:       1,
		Engine:        engine,
		MarkdownChars: utf8.RuneCountInString(markdown),
		CreatedAt:     time.Now().UnixMilli(),
		Slices:        make([]PreSliceEntry, 0, len(chunks)),
	}
	for _, c := range chunks {
		payload.Slices = append(payload.Slices, PreSliceEntry{
			Seq:            c.Sequence,
			HeadingPath:    c.HeadingPath,
			ContextSummary: buildContextSummary(docDO.Name, c.HeadingPath, int(c.Sequence), len(chunks)),
			Content:        c.Content,
		})
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("marshal pre-slices json failed,err=%w", err)
	}
	key := reviewObjectKey(docDO)
	if err := s.Storage.PutObject(ctx, key, bytes.NewReader(body), int64(len(body)), "application/json"); err != nil {
		return fmt.Errorf("put pre-slice json(%s) failed,err=%w", key, err)
	}
	reviewDO := &entity.Review{
		KnowledgeID:   docDO.KnowledgeID,
		SpaceID:       docDO.SpaceID,
		Name:          docDO.Name,
		FileExtension: docDO.FileExtension,
		URI:           docDO.URI,
		FormatType:    reviewFormatType(docDO.DocumentType),
		Status:        entity.ReviewStatusCompleted,
		ChunkRespURI:  key,
		CreatorID:     docDO.CreatorID,
	}
	if err := s.ReviewRepo.Upsert(ctx, reviewDO); err != nil {
		return err
	}
	logs.CtxInfof(ctx, "[knowledge] document %d pre-slices into %d chunks,review=%d", docDO.ID, len(chunks), reviewDO.ID)
	return nil
}

func (s *serviceImpl) GetDocumentReview(ctx context.Context, documentID int64) (*DocumentReviewResult, error) {
	docDO, err := s.DocumentRepo.GetByID(ctx, documentID)
	if err != nil {
		return nil, err
	}
	if docDO == nil {
		return nil, errorx.New(errno.ErrKnowledgeDocumentNotFoundCode)
	}
	out := &DocumentReviewResult{DocumentID: docDO.ID, Status: entity.ReviewStatusProcessing}
	review, err := s.ReviewRepo.GetByURI(ctx, docDO.KnowledgeID, docDO.URI)
	if err != nil {
		return nil, err
	}
	if review == nil {
		return out, nil
	}
	out.Status = review.Status
	if review.ChunkRespURI == "" {
		return out, nil
	}
	rc, err := s.Storage.GetObject(ctx, review.ChunkRespURI)
	if err != nil {
		return nil, fmt.Errorf("get pre-slice json(%s) failed,err=%w", review.ChunkRespURI, err)
	}
	defer func() { _ = rc.Close() }()

	var payload PreSliceJSON
	if err := json.NewDecoder(rc).Decode(&payload); err != nil {
		return nil, fmt.Errorf("decode pre-slice json(%s) failed,err=%w", review.ChunkRespURI, err)
	}
	out.Engine = payload.Engine
	out.MarkdownChars = payload.MarkdownChars
	out.Slices = payload.Slices
	return out, nil
}

func reviewEnabled() bool {
	return envkey.GetBoolD("MINICOZE_REVIEW_ENABLED", true)
}

type ConfirmReviewParams struct {
	DocumentID int64
	Slices     []PreSliceEntry
	UserID     int64
}

func (s *serviceImpl) ConfirmDocumentReview(ctx context.Context, params ConfirmReviewParams) (int, error) {
	if params.DocumentID <= 0 {
		return 0, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "document id is required"))
	}
	docDO, err := s.DocumentRepo.GetByID(ctx, params.DocumentID)
	if err != nil {
		return 0, err
	}
	if docDO == nil {
		return 0, errorx.New(errno.ErrKnowledgeDocumentNotFoundCode)
	}
	reviewDO, err := s.ReviewRepo.GetByURI(ctx, docDO.KnowledgeID, docDO.URI)
	if err != nil {
		return 0, err
	}
	if reviewDO == nil || reviewDO.ChunkRespURI == "" {
		return 0, nonRetryable(errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "no pre-slice found for this document")))
	}

	// 只有「文档在待审阅 + review 行还是已完成」才允许确认。
	// 否则重复确认、已过期确认都会再走一遍 ReplaceByDocument，把已生效的切片又替换一次。
	if docDO.Status != entity.DocumentStatusReview {
		return 0, errorx.New(errno.ErrKnowledgeInvalidParamCode,
			errorx.KV("msg", "document is not waiting for review"))
	}
	if reviewDO.Status != entity.ReviewStatusCompleted {
		return 0, errorx.New(errno.ErrKnowledgeInvalidParamCode,
			errorx.KV("msg", "review is not pending (already confirmed or expired)"))
	}
	meta := PreSliceJSON{}
	rc, err := s.Storage.GetObject(ctx, reviewDO.ChunkRespURI)
	if err != nil {
		return 0, fmt.Errorf("get pre-slice json(%s) failed,err=%w", reviewDO.ChunkRespURI, err)
	}
	derr := json.NewDecoder(rc).Decode(&meta)
	_ = rc.Close()
	if derr != nil {
		return 0, fmt.Errorf("decode pre-slice json(%s) failed,err=%w", reviewDO.ChunkRespURI, derr)
	}
	engine := meta.Engine
	entries := params.Slices
	if len(entries) == 0 {
		entries = meta.Slices
	}
	if len(entries) == 0 {
		return 0, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "no slice to confirm"))
	}

	count, err := s.applySlices(ctx, docDO, engine, entries)
	if err != nil {
		return 0, err
	}

	if len(params.Slices) > 0 {
		payload := &PreSliceJSON{
			Version:       entity.ReviewDefaultVersion,
			Engine:        engine,
			MarkdownChars: meta.MarkdownChars,
			CreatedAt:     time.Now().UnixMilli(),
			Slices:        params.Slices,
		}
		body, merr := json.Marshal(payload)
		if merr != nil {
			return 0, fmt.Errorf("marshal confirmed pre-slice json failed: %v", merr)
		} else if perr := s.Storage.PutObject(ctx, reviewDO.ChunkRespURI, bytes.NewReader(body), int64(len(body)), "application/json"); perr != nil {
			return 0, fmt.Errorf("put confirmed pre-slice json(%s) failed,err=%w", reviewDO.ChunkRespURI, err)
		}
	}
	if err := s.ReviewRepo.UpdateStatus(ctx, reviewDO.ID, entity.ReviewStatusExpired); err != nil {
		logs.CtxWarnf(ctx, "[knowledge] mark review %d expired failed: %v", reviewDO.ID, err)
	}
	logs.CtxInfof(ctx, "[knowledge] document %d confirmed with %d slices", docDO.ID, count)
	return count, nil
}

func (s *serviceImpl) applySlices(ctx context.Context, docDO *entity.Document, engine string, entries []PreSliceEntry) (int, error) {
	sliceDOs := make([]*entity.Slice, 0, len(entries))
	charCount := 0
	for i, e := range entries {
		content := strings.TrimSpace(e.Content)
		if content == "" {
			continue
		}
		seq := e.Seq
		if seq <= 0 {
			seq = float64(i + 1)
		}
		sliceDOs = append(sliceDOs, &entity.Slice{
			KnowledgeID:    docDO.KnowledgeID,
			DocumentID:     docDO.ID,
			Content:        content,
			ContextSummary: e.ContextSummary,
			HeadingPath:    e.HeadingPath,
			Sequence:       seq,
			CreatorID:      docDO.CreatorID,
			SpaceID:        docDO.SpaceID,
			Status:         entity.SliceStatusProcessing,
		})
		charCount += utf8.RuneCountInString(content)
	}
	if len(sliceDOs) == 0 {
		return 0, errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "no valid slice to index"))
	}

	oldSliceIDs, err := s.SliceRepo.ReplaceByDocument(ctx, docDO.ID, sliceDOs)
	if err != nil {
		return 0, err
	}

	if err := s.indexToMilvus(ctx, docDO, sliceDOs); err != nil {
		return 0, err
	}
	if err := s.indexToES(ctx, docDO, sliceDOs); err != nil {
		return 0, err
	}

	if len(oldSliceIDs) > 0 {
		if eerr := s.emit(ctx, entity.NewDeleteKnowledgeDataEvent(docDO.KnowledgeID, oldSliceIDs)); eerr != nil {
			logs.CtxWarnf(ctx, "[knowledge] emit delete event for stale slices of doc %d failed: %v", docDO.ID, eerr)
		}
	}
	ids := make([]int64, 0, len(sliceDOs))
	for _, sl := range sliceDOs {
		ids = append(ids, sl.ID)
	}
	if err := s.SliceRepo.UpdateStatus(ctx, ids, int16(entity.SliceStatusEffective)); err != nil {
		return 0, err
	}
	if err := s.DocumentRepo.FinishChunking(ctx, docDO.ID, engine, int64(len(sliceDOs)), int64(charCount)); err != nil {
		return 0, err
	}
	return len(sliceDOs), nil
}

func reviewFormatType(t entity.DocumentType) entity.FormatType {
	switch t {
	case entity.DocumentTypeTable:
		return entity.FormatTypeTable
	case entity.DocumentTypeImage:
		return entity.FormatTypeImage
	default:
		return entity.FormatTypeText
	}
}
