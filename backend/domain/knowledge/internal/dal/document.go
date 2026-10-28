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

func (dao *DocumentDAO) ResetForReindex(ctx context.Context, documentID int64, parseRule *entity.DocumentParseRule) error {
	d := dao.query.KnowledgeDocument
	updates := model.KnowledgeDocument{
		Status:     int16(entity.DocumentStatusUploading),
		FailReason: "",
		UpdatedAt:  time.Now().UnixMilli(),
	}
	fields := []field.Expr{d.Status, d.FailReason, d.UpdatedAt}
	if parseRule != nil {
		updates.ParseRule = parseRule
		fields = append(fields, d.ParseRule)
	}
	res, err := d.WithContext(ctx).Where(d.ID.Eq(documentID)).Select(fields...).Updates(&updates)
	if err != nil {
		return fmt.Errorf("reset document %d for reindex: %w", documentID, err)
	}
	if res.RowsAffected == 0 {
		return errorx.New(errno.ErrKnowledgeDocumentNotFoundCode)
	}
	return nil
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
	q := dao.query.KnowledgeDocument
	_, err := q.WithContext(ctx).
		Where(q.ID.Eq(documentID)).
		Select(
			q.URI,
			q.Size,
			q.CharCount,
			q.UpdatedAt,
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

func (dao *DocumentDAO) StartChunking(ctx context.Context, documentID int64, staleBefore int64) (bool, error) {
	d := dao.query.KnowledgeDocument
	info, err := d.WithContext(ctx).
		Where(
			d.ID.Eq(documentID),
			field.Or(
				d.Status.Eq(int16(entity.DocumentStatusUploading)),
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

const maxFailReasonRunes = 1000

func (dao *DocumentDAO) MarkFailed(ctx context.Context, documentID int64, reason string) error {
	if runes := []rune(reason); len(runes) > maxFailReasonRunes {
		reason = string(runes[:maxFailReasonRunes])
	}
	_, err := dao.query.KnowledgeDocument.WithContext(ctx).
		Where(dao.query.KnowledgeDocument.ID.Eq(documentID),
			dao.query.KnowledgeDocument.Status.In(
				int16(entity.DocumentStatusUploading),
				int16(entity.DocumentStatusChunking),
			)).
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
