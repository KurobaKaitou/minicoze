package dal

import (
	"context"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"gorm.io/gorm"
)

func NewSliceDAO(db *gorm.DB) *SliceDAO {
	return &SliceDAO{
		query: query.Use(db),
	}

}

type SliceDAO struct {
	query *query.Query
}

func (dao *SliceDAO) ListIDsByDocument(ctx context.Context, documentID int64) ([]int64, error) {
	sliceIDs := make([]int64, 0)
	if err := dao.query.KnowledgeDocumentSlice.WithContext(ctx).Unscoped().
		Where(dao.query.KnowledgeDocumentSlice.DocumentID.Eq(documentID)).
		Order(dao.query.KnowledgeDocumentSlice.ID.Asc()).
		Select(dao.query.KnowledgeDocumentSlice.ID).
		Scan(&sliceIDs); err != nil {
		return nil, fmt.Errorf("list document slice ids: %w", err)
	}
	return sliceIDs, nil
}

// sliceInsertBatchSize 单条 INSERT 塞多少行。一次几千行的 INSERT 会让 SQL 文本非常长，
// 分批也避免撞上驱动/服务端的语句长度限制。
const sliceInsertBatchSize = 200

// ReplaceByDocument 原子替换某文档的全部切片：软删旧切片 → 批量插入新切片（回填 ID）。
//
// 放在一个事务里的理由：
//   - I3 重切必须幂等：唯一索引 uniq_knowledge_document_slice_doc_seq(document_id, sequence)
//     只对 deleted_at IS NULL 的行生效，所以「先软删旧的、再插新的」既安全又幂等
//   - 顺带返回被软删的旧切片 ID，用于清检索引擎里的旧副本。必须是**先查后删**：
//     软删之后默认作用域就查不到了（PLAN.md §8 第 22 条）
func (dao *SliceDAO) ReplaceByDocument(ctx context.Context, documentID int64, sliceDOs []*entity.Slice) (oldSliceIDs []int64, err error) {
	err = dao.query.Transaction(func(tx *query.Query) error {
		s := tx.KnowledgeDocumentSlice
		now := time.Now().UnixMilli()

		// 1) 先查旧 ID
		oldSliceIDs = make([]int64, 0)
		if err := s.WithContext(ctx).Where(s.DocumentID.Eq(documentID)).Select(s.ID).Scan(&oldSliceIDs); err != nil {
			return fmt.Errorf("list old slice ids: %w", err)
		}

		// 2) 软删旧切片
		if len(oldSliceIDs) > 0 {
			if _, err := s.WithContext(ctx).
				Where(s.DocumentID.Eq(documentID)).
				Updates(map[string]interface{}{"deleted_at": now}); err != nil {
				return fmt.Errorf("soft delete old slices: %w", err)
			}
		}

		// 3) 批量插入新切片
		if len(sliceDOs) == 0 {
			return nil
		}
		for start := 0; start < len(sliceDOs); start += sliceInsertBatchSize {
			end := min(start+sliceInsertBatchSize, len(sliceDOs))
			batch := make([]*model.KnowledgeDocumentSlice, 0, end-start)
			for _, sliceDO := range sliceDOs[start:end] {
				batch = append(batch, sliceDo2Po(sliceDO))
			}
			if err := s.WithContext(ctx).Create(batch...); err != nil {
				return fmt.Errorf("insert slices: %w", err)
			}
			for i, po := range batch {
				sliceDOs[start+i].ID = po.ID
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return oldSliceIDs, nil
}

func sliceDo2Po(sliceDO *entity.Slice) *model.KnowledgeDocumentSlice {
	return &model.KnowledgeDocumentSlice{
		KnowledgeID:    sliceDO.KnowledgeID,
		DocumentID:     sliceDO.DocumentID,
		Content:        sliceDO.Content,
		ContextSummary: sliceDO.ContextSummary,
		ParentContent:  sliceDO.ParentContent,
		HeadingPath:    sliceDO.HeadingPath,
		Sequence:       sliceDO.Sequence,
		CreatorID:      sliceDO.CreatorID,
		SpaceID:        sliceDO.SpaceID,
		Status:         int16(sliceDO.Status),
		FailReason:     sliceDO.FailReason,
		Hit:            sliceDO.Hit,
	}
}

func (dao *SliceDAO) ListByDocument(ctx context.Context, documentID int64, offset, limit int) ([]*entity.Slice, int64, error) {
	slicePOs, total, err := dao.query.KnowledgeDocumentSlice.WithContext(ctx).
		Where(dao.query.KnowledgeDocumentSlice.DocumentID.Eq(documentID)).
		Order(dao.query.KnowledgeDocumentSlice.ID.Asc()).
		FindByPage(offset, limit)
	if err != nil {
		return nil, 0, fmt.Errorf("list document slices: %w", err)
	}
	return slices.Transform(slicePOs, slicePo2Do), total, nil
}

func slicePo2Do(slicePO *model.KnowledgeDocumentSlice) *entity.Slice {
	return &entity.Slice{
		ID:             slicePO.ID,
		KnowledgeID:    slicePO.KnowledgeID,
		DocumentID:     slicePO.DocumentID,
		Content:        slicePO.Content,
		ContextSummary: slicePO.ContextSummary,
		ParentContent:  slicePO.ParentContent,
		HeadingPath:    slicePO.HeadingPath,
		Sequence:       slicePO.Sequence,
		CreatorID:      slicePO.CreatorID,
		SpaceID:        slicePO.SpaceID,
		Status:         entity.SliceStatus(slicePO.Status),
		FailReason:     slicePO.FailReason,
		Hit:            slicePO.Hit,
		CreatedAt:      slicePO.CreatedAt,
		UpdatedAt:      slicePO.UpdatedAt,
	}
}
