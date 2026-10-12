package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gen/field"
	"gorm.io/gorm"
)

func NewDocumentDAO(db *gorm.DB) *DocumentDAO {
	return &DocumentDAO{
		query: query.Use(db),
	}
}

type DocumentDAO struct {
	query *query.Query
}

func (dao *DocumentDAO) Create(ctx context.Context, documentDO *entity.Document) error {
	documentPO := documentDo2Po(documentDO)
	if err := dao.query.KnowledgeDocument.WithContext(ctx).Create(documentPO); err != nil {
		return fmt.Errorf("create document: %w", err)
	}
	documentDO.ID = documentPO.ID
	return nil
}

func (dao *DocumentDAO) GetByID(ctx context.Context, documentID int64) (*entity.Document, error) {
	documentPO, err := dao.query.KnowledgeDocument.WithContext(ctx).Where(dao.query.KnowledgeDocument.ID.Eq(documentID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errorx.New(errno.ErrKnowledgeDocumentNotFoundCode)
	}
	if err != nil {
		return nil, fmt.Errorf("get document: %w", err)
	}
	return documentPo2Do(documentPO), nil
}

func (dao *DocumentDAO) ListByKnowledge(ctx context.Context, knowledgeID int64, keyword string, offset, limit int) ([]*entity.Document, int64, error) {
	q := dao.query.KnowledgeDocument.WithContext(ctx).Where(dao.query.KnowledgeDocument.KnowledgeID.Eq(knowledgeID))
	if keyword != "" {
		q = q.Where(dao.query.KnowledgeDocument.Name.Like("%" + keyword + "%"))
	}
	documentPOs, total, err := q.Order(dao.query.KnowledgeDocument.ID.Asc()).FindByPage(offset, limit)
	if err != nil {
		return nil, 0, fmt.Errorf("count documents: %w", err)
	}
	return slices.Transform(documentPOs, documentPo2Do), total, nil
}

func (dao *DocumentDAO) UpdateName(ctx context.Context, documentID int64, name string) error {
	_, err := dao.query.KnowledgeDocument.WithContext(ctx).
		Where(dao.query.KnowledgeDocument.ID.Eq(documentID)).
		UpdateSimple(dao.query.KnowledgeDocument.Name.Value(name))
	if err != nil {
		return fmt.Errorf("update document: %w", err)
	}
	return nil
}

func (dao *DocumentDAO) UpdateURI(ctx context.Context, documentID int64, uri string, size, charCount int64) error {
	_, err := dao.query.KnowledgeDocument.WithContext(ctx).
		Where(dao.query.KnowledgeDocument.ID.Eq(documentID)).
		Select(
			dao.query.KnowledgeDocument.URI,
			dao.query.KnowledgeDocument.Size,
			dao.query.KnowledgeDocument.CharCount,
			dao.query.KnowledgeDocument.UpdatedAt,
		).Updates(&model.KnowledgeDocument{
		URI:       uri,
		Size:      size,
		CharCount: charCount,
		UpdatedAt: time.Now().UnixMilli(),
	})
	if err != nil {
		return fmt.Errorf("update document: %w", err)
	}
	return nil
}

func (dao *DocumentDAO) Delete(ctx context.Context, documentID int64) error {
	return dao.query.Transaction(func(tx *query.Query) error {
		now := time.Now().UnixMilli()
		if _, err := tx.KnowledgeDocumentSlice.WithContext(ctx).
			Where(tx.KnowledgeDocumentSlice.DocumentID.Eq(documentID)).
			Updates(map[string]interface{}{
				"deleted_at": now,
			}); err != nil {
			return fmt.Errorf("delete document slices: %w", err)
		}
		if _, err := tx.KnowledgeDocument.WithContext(ctx).
			Where(tx.KnowledgeDocument.ID.Eq(documentID)).
			Updates(map[string]interface{}{
				"deleted_at": now,
			}); err != nil {
			return fmt.Errorf("delete document: %w", err)
		}
		return nil
	})
}

func documentDo2Po(documentDO *entity.Document) *model.KnowledgeDocument {
	return &model.KnowledgeDocument{
		KnowledgeID:   documentDO.KnowledgeID,
		Name:          documentDO.Name,
		FileExtension: documentDO.FileExtension,
		DocumentType:  int16(documentDO.DocumentType),
		URI:           documentDO.URI,
		Size:          documentDO.Size,
		SliceCount:    documentDO.SliceCount,
		CharCount:     documentDO.CharCount,
		CreatorID:     documentDO.CreatorID,
		SpaceID:       documentDO.SpaceID,
		SourceType:    int16(documentDO.SourceType),
		Status:        int16(documentDO.Status),
		FailReason:    documentDO.FailReason,
		ParseEngine:   documentDO.ParseEngine,
		ParseRule:     documentDO.ParseRule,
		TableInfo:     documentDO.TableInfo,
	}
}

// StartChunking 抢文档的处理权（PLAN.md 不变量 I1 的 CAS），返回是否抢到。
//
// 抢得到的三种情况：
//   - status=0 上传中：正常首投
//   - status=9 失败：允许被重新投递重试（补偿扫描不扫 9，否则坏文件每轮都被重跑一次）
//   - status=4 分片中 且 updated_at 早于 staleBefore：上一个 worker 死了，租约过期
//
// 抢不到：status=4 且刚更新过（有 worker 正在处理）/ 已完成（1/2/3）
//
// 为什么不用 Redis 做这把锁（coze 用 Redis 缓存 ProcessingIDs 来补偿 MQ 的不可靠）：
// Redis 会丢（重启 / 淘汰），PG 不会；而且这条 SQL 把「抢锁 + 推进状态」一次做完，
// 不存在两次往返之间的窗口。
func (dao *DocumentDAO) StartChunking(ctx context.Context, documentID int64, staleBefore int64) (bool, error) {
	d := dao.query.KnowledgeDocument
	info, err := d.WithContext(ctx).
		Where(
			d.ID.Eq(documentID),
			// deleted_at IS NULL 由 gorm 的软删子句自动补（模型字段是 gorm.DeletedAt），这里不重复写
			field.Or(
				d.Status.In(int16(entity.DocumentStatusUploading), int16(entity.DocumentStatusFailed)),
				field.And(
					d.Status.Eq(int16(entity.DocumentStatusChunking)),
					d.UpdatedAt.Lt(staleBefore),
				),
			),
		).
		Updates(map[string]interface{}{
			"status":     int16(entity.DocumentStatusChunking),
			"updated_at": time.Now().UnixMilli(),
		})
	if err != nil {
		return false, fmt.Errorf("start chunking: %w", err)
	}
	return info.RowsAffected == 1, nil
}

// FinishChunking 索引成功：回填统计 + 置 status=1。
//
// 这是 I4「正本 → 派生 → 状态」的最后一步：切片已经落库了才置 1；
// 反过来做会出现「状态说好了、数据还没落」的窗口。
func (dao *DocumentDAO) FinishChunking(ctx context.Context, documentID int64, parseEngine string, sliceCount, charCount int64) error {
	_, err := dao.query.KnowledgeDocument.WithContext(ctx).
		Where(dao.query.KnowledgeDocument.ID.Eq(documentID)).
		Updates(map[string]interface{}{
			"status":       int16(entity.DocumentStatusEnable),
			"parse_engine": parseEngine,
			"slice_count":  sliceCount,
			"char_count":   charCount,
			"fail_reason":  "",
			"updated_at":   time.Now().UnixMilli(),
		})
	if err != nil {
		return fmt.Errorf("finish chunking: %w", err)
	}
	return nil
}

// maxFailReasonRunes 失败原因是要给人看的，别把整段堆栈塞进 DB。
// 按 rune 截断（按字节截会切碎 UTF-8，PG 会直接报错）。
const maxFailReasonRunes = 1000

// MarkFailed 索引失败（不可重试的内容/格式问题）：置 status=9 + fail_reason（I6）
func (dao *DocumentDAO) MarkFailed(ctx context.Context, documentID int64, reason string) error {
	if runes := []rune(reason); len(runes) > maxFailReasonRunes {
		reason = string(runes[:maxFailReasonRunes])
	}
	_, err := dao.query.KnowledgeDocument.WithContext(ctx).
		Where(dao.query.KnowledgeDocument.ID.Eq(documentID)).
		Updates(map[string]interface{}{
			"status":      int16(entity.DocumentStatusFailed),
			"fail_reason": reason,
			"updated_at":  time.Now().UnixMilli(),
		})
	if err != nil {
		return fmt.Errorf("mark document failed: %w", err)
	}
	return nil
}

// ListStale 补偿扫描用：status 卡在 0/4 且 updated_at 早于 staleBefore 的文档。
//
// 只扫这两个状态：9（失败）是终态，重复投递只会让坏文件每轮都被重跑一次。
func (dao *DocumentDAO) ListStale(ctx context.Context, staleBefore int64, limit int) ([]*entity.Document, error) {
	if limit <= 0 {
		limit = 100
	}
	d := dao.query.KnowledgeDocument
	documentPOs, err := d.WithContext(ctx).
		Where(
			d.Status.In(int16(entity.DocumentStatusUploading), int16(entity.DocumentStatusChunking)),
			d.UpdatedAt.Lt(staleBefore),
		).
		Order(d.UpdatedAt.Asc()).
		Limit(limit).
		Find()
	if err != nil {
		return nil, fmt.Errorf("list stale documents: %w", err)
	}
	return slices.Transform(documentPOs, documentPo2Do), nil
}

func documentPo2Do(documentPO *model.KnowledgeDocument) *entity.Document {
	return &entity.Document{
		ID:            documentPO.ID,
		KnowledgeID:   documentPO.KnowledgeID,
		Name:          documentPO.Name,
		FileExtension: documentPO.FileExtension,
		DocumentType:  entity.DocumentType(documentPO.DocumentType),
		URI:           documentPO.URI,
		Size:          documentPO.Size,
		SliceCount:    documentPO.SliceCount,
		CharCount:     documentPO.CharCount,
		CreatorID:     documentPO.CreatorID,
		SpaceID:       documentPO.SpaceID,
		CreatedAt:     documentPO.CreatedAt,
		UpdatedAt:     documentPO.UpdatedAt,
		SourceType:    entity.SourceType(documentPO.SourceType),
		Status:        entity.DocumentStatus(documentPO.Status),
		FailReason:    documentPO.FailReason,
		ParseEngine:   documentPO.ParseEngine,
		ParseRule:     documentPO.ParseRule,
		TableInfo:     documentPO.TableInfo,
	}
}
