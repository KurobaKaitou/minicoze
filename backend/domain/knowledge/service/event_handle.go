package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/internal/splitter"
	"github.com/KurobaKaitou/minicoze/backend/infra/document/parser"
	"github.com/KurobaKaitou/minicoze/backend/infra/es"
	"github.com/KurobaKaitou/minicoze/backend/infra/milvus"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/types/consts"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

const staleProcessingAfter = 15 * time.Minute

type nonRetryableError struct {
	err error
}

func (e nonRetryableError) Error() string {
	return e.err.Error()
}

func (e nonRetryableError) Unwrap() error {
	return e.err
}

func nonRetryable(err error) error {
	if err == nil {
		return nil
	}
	return &nonRetryableError{err: err}
}

func isNonRetryable(err error) bool {
	var target *nonRetryableError
	return errors.As(err, &target)
}

func codeOf(err error) int32 {
	var se errorx.StatusError
	if errors.As(err, &se) {
		return se.Code()
	}
	return 0
}

func (s *serviceImpl) HandleMessage(ctx context.Context, body []byte) error {
	ev := &entity.Event{}
	if err := json.Unmarshal(body, ev); err != nil {
		logs.CtxErrorf(ctx, "[knowledge] unmarshal event failed, body=%s, err=%v", string(body), err)
		return nil // 消息体坏了：重投 5 次还是坏的，直接 ACK
	}

	var err error
	switch ev.Type {
	case entity.EventTypeIndexDocuments:
		err = s.handleIndexDocuments(ctx, ev)
	case entity.EventTypeIndexDocument:
		err = s.handleIndexDocument(ctx, ev)
	case entity.EventTypeDeleteKnowledgeData:
		err = s.handleDeleteKnowledgeData(ctx, ev)
	case entity.EventTypeDropKnowledge:
		err = s.handleDropKnowledge(ctx, ev)
	case entity.EventTypeIndexSlice:
		err = s.handleIndexSlice(ctx, ev)
	case entity.EventTypeDocumentReview:
		logs.CtxInfof(ctx, "[knowledge] event %s not implemented until M6, ack and skip", ev.Type)
	default:
		logs.CtxWarnf(ctx, "[knowledge] unknown event type %q, ack and skip", ev.Type)
	}

	if err != nil && isNonRetryable(err) {
		logs.CtxErrorf(ctx, "[knowledge] non-retryable error, ack and drop: type=%s err=%v", ev.Type, err)
		return nil
	}
	return err
}

// handleIndexDocuments 批量入口：fan-out 成 N 条 index_document。
func (s *serviceImpl) handleIndexDocuments(ctx context.Context, ev *entity.Event) error {
	for _, doc := range ev.Documents {
		if doc == nil || doc.ID <= 0 {
			continue
		}
		body, err := json.Marshal(entity.NewIndexDocumentEvent(ev.KnowledgeID, doc))
		if err != nil {
			return nonRetryable(fmt.Errorf("marshal index_document event failed, err=%w", err))
		}
		if err := s.Producer.Send(ctx, consts.MQTopicKnowledge, body); err != nil {
			// 投递失败 → 重投整条 index_documents：已经投出去的会重复消费，但消费端幂等（I1）
			return err
		}
	}
	return nil
}

// handleIndexDocument 单文档全流程：解析 → 切片 → 落库 → 状态推进。
func (s *serviceImpl) handleIndexDocument(ctx context.Context, ev *entity.Event) error {
	if ev.Document == nil || ev.Document.ID <= 0 {
		return nil
	}
	documentID := ev.Document.ID

	docDO, err := s.DocumentRepo.GetByID(ctx, documentID)
	if err != nil {
		if codeOf(err) == errno.ErrKnowledgeDocumentNotFoundCode {
			logs.CtxInfof(ctx, "[knowledge] document %d is gone or deleted, ack and skip", documentID)
			return nil
		}
		return err
	}

	// I1 PG 状态机 CAS：抢到处理权才继续。
	// 抢不到 = 有别的 worker 正在处理 / 已经处理完了 → 直接 ACK（避免重复解析）。
	won, err := s.DocumentRepo.StartChunking(ctx, documentID, time.Now().Add(-staleProcessingAfter).UnixMilli())
	if err != nil {
		return err
	}
	if !won {
		logs.CtxInfof(ctx, "[knowledge] document %d is handled by another worker or already done, ack and skip", documentID)
		return nil
	}

	if err := s.chunkDocument(ctx, docDO); err != nil {
		if isNonRetryable(err) {
			// 内容/格式问题：重投多少次都一样 → 落 status=9 给人看（I6），然后 ACK
			if markErr := s.DocumentRepo.MarkFailed(ctx, documentID, errorx.ErrorWithoutStack(err)); markErr != nil {
				logs.CtxErrorf(ctx, "[knowledge] mark document %d as failed error: %v", documentID, markErr)
			}
			return err
		}
		// 可重试（对象存储/DB 抖动）：保持 status=4 交给重投；
		// 消息被丢弃也没关系 —— 补偿扫描会在 stale 窗口后重新投递
		logs.CtxWarnf(ctx, "[knowledge] index document %d failed (retryable): %v", documentID, err)
		return err
	}

	logs.CtxInfof(ctx, "[knowledge] document %d indexed", documentID)
	return nil
}

// chunkDocument 解析 + 切片 + 落库。写入顺序是硬约束（I4：正本 → 派生 → 状态）。
func (s *serviceImpl) chunkDocument(ctx context.Context, docDO *entity.Document) error {
	parseRule := docDO.ParseRule
	if parseRule == nil {
		parseRule = &entity.DocumentParseRule{}
	}
	parsingStrategy := parseRule.ParsingStrategy
	if parsingStrategy == nil {
		parsingStrategy = &entity.ParsingStrategy{ParsingType: entity.ParsingTypeFast}
	}
	chunkStrategy := parseRule.ChunkStrategy

	markdown, engine, err := s.parseDocument(ctx, docDO, parsingStrategy)
	if err != nil {
		return err
	}

	chunks := splitter.Split(markdown, splitter.OptionsFrom(chunkStrategy))
	if len(chunks) == 0 {
		return nonRetryable(errorx.New(errno.ErrKnowledgeInvalidParamCode,
			errorx.KV("msg", "no indexable text after parsing (file is empty or only separators)")))
	}

	// 预切片审阅
	if reviewEnabled() {
		if err := s.savePreSlices(ctx, docDO, engine, markdown, chunks); err != nil {
			return err
		}
		if err := s.DocumentRepo.SetStatus(ctx, docDO.ID, int16(entity.DocumentStatusReview)); err != nil {
			return err
		}
		logs.CtxInfof(ctx, "[knowledge] document %d is waiting for review (%d chunks)", docDO.ID, len(chunks))
		return nil
	}

	// 派生(PG 正文): 切片先落 status = 0 处理中
	sliceDOs := make([]*entity.Slice, 0, len(chunks))
	for _, c := range chunks {
		sliceDOs = append(sliceDOs, &entity.Slice{
			KnowledgeID:    docDO.KnowledgeID,
			DocumentID:     docDO.ID,
			Content:        c.Content,
			ContextSummary: buildContextSummary(docDO.Name, c.HeadingPath, int(c.Sequence), len(chunks)),
			ParentContent:  c.ParentContent,
			HeadingPath:    c.HeadingPath,
			Sequence:       c.Sequence,
			CreatorID:      docDO.CreatorID,
			SpaceID:        docDO.SpaceID,
			Status:         entity.SliceStatusProcessing,
		})
	}
	oldSliceIDs, err := s.SliceRepo.ReplaceByDocument(ctx, docDO.ID, sliceDOs)
	if err != nil {
		return err
	}

	if len(oldSliceIDs) > 0 {
		// 清理副本
		if err := s.emit(ctx, entity.NewDeleteKnowledgeDataEvent(docDO.KnowledgeID, oldSliceIDs)); err != nil {
			logs.CtxWarnf(ctx, "[knowledge] emit delete event for stale slices of doc %d failed: %v", docDO.ID, err)
		}
	}

	// 向量化 + 写 milvus
	if err := s.indexToMilvus(ctx, docDO, sliceDOs); err != nil {
		return err
	}
	if err := s.indexToES(ctx, docDO, sliceDOs); err != nil {
		return err
	}
	// 修改切片状态使得切片生效
	sliceIDs := make([]int64, 0, len(sliceDOs))
	for _, sl := range sliceDOs {
		sliceIDs = append(sliceIDs, sl.ID)
	}

	if err := s.SliceRepo.UpdateStatus(ctx, sliceIDs, int16(entity.SliceStatusEffective)); err != nil {
		return err
	}

	return s.DocumentRepo.FinishChunking(ctx, docDO.ID, engine, int64(len(chunks)), int64(utf8.RuneCountInString(markdown)))
}

// parseDocument 取原件 → 解析 → 产物落对象存储（命中缓存则跳过解析）。
func (s *serviceImpl) parseDocument(ctx context.Context, docDO *entity.Document, ps *entity.ParsingStrategy) (markdown, engine string, err error) {
	if docDO.URI == "" {
		return "", "", nonRetryable(errorx.New(errno.ErrKnowledgeInvalidParamCode, errorx.KV("msg", "document has no object uri")))
	}

	p, err := s.DocParser.ParserFor(docDO.FileExtension)
	if err != nil {
		// 没有引擎支持这种扩展名（pdf/docx/图片留给 M6 的 MinerU）→ 判死并写进 fail_reason
		return "", "", nonRetryable(err)
	}
	engine = p.Name()

	parsedKey := parsedObjectKey(docDO, engine)
	if cached, ok := s.readParsedCache(ctx, parsedKey); ok {
		logs.CtxInfof(ctx, "[knowledge] document %d hit parsed cache: %s", docDO.ID, parsedKey)
		return cached, engine, nil
	}

	rc, err := s.Storage.GetObject(ctx, docDO.URI)
	if err != nil {
		return "", "", fmt.Errorf("get origin object(%s) failed, err=%w", docDO.URI, err)
	}
	content, err := io.ReadAll(rc)
	_ = rc.Close()
	if err != nil {
		return "", "", fmt.Errorf("read origin object(%s) failed, err=%w", docDO.URI, err)
	}

	res, err := p.Parse(ctx, &parser.Request{
		FileName:      docDO.Name,
		FileExtension: docDO.FileExtension,
		Content:       content,
		Options:       parserOptionsOf(ps),
	})
	if err != nil {
		if parser.IsContentError(err) {
			return "", "", nonRetryable(err)
		}
		return "", "", err
	}
	if res == nil {
		return "", "", nonRetryable(errorx.New(errno.ErrKnowledgeInvalidParamCode,
			errorx.KV("msg", "parser returned empty result without error")))
	}

	if err := s.Storage.PutObject(ctx, parsedKey,
		strings.NewReader(res.Markdown), int64(len(res.Markdown)), "text/markdown; charset=utf-8"); err != nil {
		logs.CtxWarnf(ctx, "[knowledge] cache parsed artifact for doc %d failed: %v", docDO.ID, err)
	}
	return res.Markdown, engine, nil
}

func (s *serviceImpl) indexToMilvus(ctx context.Context, docDO *entity.Document, sliceDOs []*entity.Slice) error {
	collection := milvusCollection(docDO.KnowledgeID)

	texts := make([]string, 0, len(sliceDOs))
	for _, sl := range sliceDOs {
		texts = append(texts, sliceIndexText(sl))
	}
	hybrid, err := s.Embedder.EmbedHybrid(ctx, texts, false)
	if err != nil {
		return fmt.Errorf("embed slices of document %d failed, err=%w", docDO.ID, err)
	}
	if len(hybrid.Dense) != len(sliceDOs) || len(hybrid.Sparse) != len(sliceDOs) {
		return fmt.Errorf("embed result count mismatch: want %d, got dense=%d sparse=%d", len(sliceDOs), len(hybrid.Dense), len(hybrid.Sparse))
	}
	if err := s.VectorStore.EnsureCollection(ctx, collection, len(hybrid.Dense[0])); err != nil {
		return err
	}
	rows := make([]milvus.Row, 0, len(sliceDOs))
	for idx, sl := range sliceDOs {
		row := milvus.Row{
			SliceID:    sl.ID,
			DocumentID: sl.DocumentID,
			Content:    sl.Content,
			Dense:      hybrid.Dense[idx],
		}
		if sp := hybrid.Sparse[idx]; len(sp.Indices) > 0 && len(sp.Values) == len(sp.Indices) {
			row.Sparse = &milvus.SparseVector{Positions: sp.Indices, Values: sp.Values}
		}
		rows = append(rows, row)
	}
	return s.VectorStore.Upsert(ctx, collection, rows)
}

// indexToES
func (s *serviceImpl) indexToES(ctx context.Context, docDO *entity.Document, sliceDOs []*entity.Slice) error {
	index := esIndexName(docDO.KnowledgeID)
	if err := s.TextStore.EnsureIndex(ctx, index); err != nil {
		return err
	}
	docs := make([]es.Doc, 0, len(sliceDOs))
	for _, sl := range sliceDOs {
		docs = append(docs, es.Doc{
			ID:          sl.ID,
			CreatorID:   sl.CreatorID,
			TextContent: sliceIndexText(sl),
		})
	}
	if err := s.TextStore.IndexDocs(ctx, index, docs); err != nil {
		return fmt.Errorf("index %d slices of document %d into es(%s) failed,err=%w", len(docs), docDO.ID, index, err)
	}
	return nil
}

func (s *serviceImpl) readParsedCache(ctx context.Context, key string) (string, bool) {
	if _, exists, err := s.Storage.StatObject(ctx, key); err != nil || !exists {
		return "", false
	}
	rc, err := s.Storage.GetObject(ctx, key)
	if err != nil {
		return "", false
	}
	defer func() { _ = rc.Close() }()
	b, err := io.ReadAll(rc)
	if err != nil || strings.TrimSpace(string(b)) == "" {
		return "", false
	}
	return string(b), true
}

func (s *serviceImpl) handleIndexSlice(ctx context.Context, ev *entity.Event) error {
	if ev.Slice == nil || ev.Slice.ID <= 0 {
		return nil
	}
	sliceDO, err := s.SliceRepo.GetByID(ctx, ev.Slice.ID)
	if err != nil {
		return err
	}
	if sliceDO == nil {
		logs.CtxInfof(ctx, "[knowledge] slice %d is gone, ack and skip", ev.Slice.ID)
		return nil
	}
	docDO, err := s.DocumentRepo.GetByID(ctx, sliceDO.DocumentID)
	if err != nil {
		if codeOf(err) == errno.ErrKnowledgeDocumentNotFoundCode {
			return nil
		}
		return err
	}
	if docDO == nil {
		return nil
	}
	if err = s.indexToMilvus(ctx, docDO, []*entity.Slice{sliceDO}); err != nil {
		return err
	}
	if err := s.indexToES(ctx, docDO, []*entity.Slice{sliceDO}); err != nil {
		return err
	}
	if err := s.SliceRepo.UpdateStatus(ctx, []int64{sliceDO.ID}, int16(entity.SliceStatusEffective)); err != nil {
		return err
	}
	logs.CtxInfof(ctx, "[knowledge] slice %d re-indexed (knowledge=%d document=%d)", sliceDO.ID, sliceDO.KnowledgeID, sliceDO.DocumentID)
	return nil

}

// handleDeleteKnowledgeData 删文档 / 删切片后清检索引擎里的副本。
func (s *serviceImpl) handleDeleteKnowledgeData(ctx context.Context, ev *entity.Event) error {
	if len(ev.SliceIDs) == 0 {
		return nil
	}
	collection := milvusCollection(ev.KnowledgeID)

	if err := s.VectorStore.DeleteByIDs(ctx, collection, ev.SliceIDs); err != nil {
		return err
	}
	indexName := esIndexName(ev.KnowledgeID)
	if err := s.TextStore.DeleteByIDs(ctx, indexName, ev.SliceIDs); err != nil {
		return err
	}
	logs.CtxInfof(ctx, "[knowledge] deleted %d slice vectors from %s", len(ev.SliceIDs), collection)
	return nil
}

func (s *serviceImpl) handleDropKnowledge(ctx context.Context, ev *entity.Event) error {
	collection := milvusCollection(ev.KnowledgeID)
	if err := s.VectorStore.DropCollection(ctx, collection); err != nil {
		return err
	}
	indexName := esIndexName(ev.KnowledgeID)
	if err := s.TextStore.DropIndex(ctx, indexName); err != nil {
		return err
	}
	if err := s.KnowledgeRepo.MarkDropped(ctx, ev.KnowledgeID); err != nil {
		logs.CtxWarnf(ctx, "[knowledge] mark knowledge %d dropped failed: %v", ev.KnowledgeID, err)
	}
	logs.CtxInfof(ctx, "[knowledge] dropped collection %s", collection)
	return nil
}

func milvusCollection(knowledgeID int64) string {
	return fmt.Sprintf("minicoze_%d", knowledgeID)
}

// esIndexName ES 索引名与 Milvus collection 同名：排查时两边一看就对上（已确认的命名口径）
func esIndexName(knowledgeID int64) string {
	return fmt.Sprintf("minicoze_%d", knowledgeID)
}

func sliceIndexText(sl *entity.Slice) string {
	if sl.ContextSummary == "" {
		return sl.Content
	}
	return sl.ContextSummary + "\n" + sl.Content
}

// buildContextSummary Contextual Retrieval 的上下文说明（D11 ④）。
func buildContextSummary(docName, headingPath string, seq, total int) string {
	var sb strings.Builder
	sb.WriteString("《")
	sb.WriteString(docName)
	sb.WriteString("》")
	if headingPath != "" {
		sb.WriteString(headingPath)
		sb.WriteString("：")
	}
	fmt.Fprintf(&sb, "第 %d/%d 段。", seq, total)
	return sb.String()
}

// parsedObjectKey 解析产物的对象 key。
func parsedObjectKey(docDO *entity.Document, engine string) string {
	dir := docDO.URI
	if idx := strings.LastIndex(dir, "/"); idx >= 0 {
		dir = dir[:idx+1]
	}
	return dir + "parsed." + engine + ".md"
}

func parserOptionsOf(ps *entity.ParsingStrategy) parser.Options {
	if ps == nil {
		return parser.Options{}
	}
	return parser.Options{
		ParsingType:     ps.ParsingType,
		ImageExtraction: ps.ImageExtraction,
		TableExtraction: ps.TableExtraction,
		ImageOCR:        ps.ImageOCR,
	}
}
