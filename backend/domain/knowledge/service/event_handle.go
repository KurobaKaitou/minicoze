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
	case entity.EventTypeIndexSlice, entity.EventTypeDocumentReview:
		logs.CtxInfof(ctx, "[knowledge] event %s not implemented until M5/M6, ack and skip", ev.Type)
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
// 拆开的好处是每篇文档独立重试 —— 一篇坏文档不会把同批的其他文档一起拖下水。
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

	// I2 正本可见性检查：文档已软删（或压根不存在）就直接 ACK。
	// 少了这一步，delete_knowledge_data 与 index_document 乱序时会把已删文档的切片
	// 重新写进向量库 —— 那是**永久幽灵**（文档列表里看不到，检索却一直召回）。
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

	// ① 解析（I5：产物落 MinIO，重投/重切时直接取，不再解析一次）
	markdown, engine, err := s.parseDocument(ctx, docDO, parsingStrategy)
	if err != nil {
		return err
	}

	// ② 切片
	chunks := splitter.Split(markdown, splitter.OptionsFrom(chunkStrategy))
	if len(chunks) == 0 {
		return nonRetryable(errorx.New(errno.ErrKnowledgeInvalidParamCode,
			errorx.KV("msg", "no indexable text after parsing (file is empty or only separators)")))
	}

	// ③ 派生：先软删旧切片再插新的（重切幂等，I3）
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
			// M2 没有向量/ES 副本，切片落库即可用 → 直接生效。
			// M3 起改成先写 0(处理中)，向量写完再置 1（I4）。
			Status: entity.SliceStatusEffective,
		})
	}
	oldSliceIDs, err := s.SliceRepo.ReplaceByDocument(ctx, docDO.ID, sliceDOs)
	if err != nil {
		return err
	}

	// 旧切片的向量副本要清掉（M3 起才真有动作）。
	// 这里投递失败不算致命：正本已经正确，M3 的对账能兜住 → 只记日志，不要让整篇文档失败。
	if len(oldSliceIDs) > 0 {
		if err := s.emit(ctx, entity.NewDeleteKnowledgeDataEvent(docDO.KnowledgeID, oldSliceIDs)); err != nil {
			logs.CtxWarnf(ctx, "[knowledge] emit delete event for stale slices of doc %d failed: %v", docDO.ID, err)
		}
	}

	// ④ 状态最后写：反过来做会出现「状态说好了、数据还没落」的窗口（I4）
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

	// I5 缓存：重投 / 重切（M5 resegment）时直接取产物，不再解析一次。
	// 引擎名拼在 key 里 → 换引擎天然不命中旧缓存。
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
		return "", "", err // 引擎侧的可重试错误（M6 的 MinerU 5xx / 超时）
	}
	if res == nil { // 引擎违约返回 (nil, nil)：当成不可重试的内容错误，别往下走
		return "", "", nonRetryable(errorx.New(errno.ErrKnowledgeInvalidParamCode,
			errorx.KV("msg", "parser returned empty result without error")))
	}

	// 落产物。写失败不影响本次索引（只是下次要重新解析一遍）
	if err := s.Storage.PutObject(ctx, parsedKey,
		strings.NewReader(res.Markdown), int64(len(res.Markdown)), "text/markdown; charset=utf-8"); err != nil {
		logs.CtxWarnf(ctx, "[knowledge] cache parsed artifact for doc %d failed: %v", docDO.ID, err)
	}
	return res.Markdown, engine, nil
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

// handleDeleteKnowledgeData 删文档 / 删切片后清检索引擎里的副本。
// M2 还没有 Milvus/ES → 只记日志；M3 起在这一步真正删（SliceIDs 就是向量主键）。
func (s *serviceImpl) handleDeleteKnowledgeData(ctx context.Context, ev *entity.Event) error {
	logs.CtxInfof(ctx, "[knowledge] delete_knowledge_data: knowledge_id=%d slices=%d (no vector store until M3, nothing to do)",
		ev.KnowledgeID, len(ev.SliceIDs))
	return nil
}

// handleDropKnowledge 删知识库：M3 起 drop Milvus collection + 删 ES index + 清 MinIO 前缀。
//
// 删序（D6）：正本（PG 行）已经由 HTTP 链路软删了，这里只负责清副本；失败就重投。
func (s *serviceImpl) handleDropKnowledge(ctx context.Context, ev *entity.Event) error {
	logs.CtxInfof(ctx, "[knowledge] drop_knowledge: knowledge_id=%d (no vector store until M3, nothing to do)", ev.KnowledgeID)
	return nil
}

// buildContextSummary Contextual Retrieval 的上下文说明（D11 ④）。
//
// M2 先用**规则生成**（零成本、确定性强）；M6 再考虑换成 LLM 生成。
// 作用：索引进 Milvus/ES 的文本 = context_summary + content（D12），
// 这句话把孤立片段放回文档语境，减少"切片脱离上下文后被误召回"。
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
//
// 原件 key 形如 knowledge/{kid}/document/{objectID}/original.{ext}
// （用对象 ID 而不是 docID 分目录 —— 上传时还没有 docID，这是 D7 两段式上传的结果），
// 产物就放**同一个目录**下的 parsed.{engine}.md，不带新字段、不需要额外索引。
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
