package dal

import (
	"context"
	"errors"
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

func (dao *SliceDAO) ListByIDs(ctx context.Context, sliceIDs []int64) ([]*entity.Slice, error) {
	if len(sliceIDs) == 0 {
		return nil, nil
	}
	s := dao.query.KnowledgeDocumentSlice
	slicePOs, err := s.WithContext(ctx).
		Where(s.ID.In(sliceIDs...)).
		Find()
	if err != nil {
		return nil, fmt.Errorf("list slices by ids: %w", err)
	}
	return slices.Transform(slicePOs, slicePo2Do), nil
}

func (dao *SliceDAO) UpdateStatus(ctx context.Context, sliceIDs []int64, status int16) error {
	if len(sliceIDs) == 0 {
		return nil
	}
	if _, err := dao.query.KnowledgeDocumentSlice.WithContext(ctx).
		Where(dao.query.KnowledgeDocumentSlice.ID.In(sliceIDs...)).
		UpdateSimple(dao.query.KnowledgeDocumentSlice.Status.Value(status)); err != nil {
		return fmt.Errorf("update slice status: %w", err)
	}
	return nil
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

func (dao *SliceDAO) Create(ctx context.Context, sliceDO *entity.Slice) error {
	slicePO := sliceDo2Po(sliceDO)
	if err := dao.query.KnowledgeDocumentSlice.WithContext(ctx).Create(slicePO); err != nil {
		return fmt.Errorf("create slice: %w", err)
	}
	sliceDO.ID = slicePO.ID
	return nil
}

func (dao *SliceDAO) GetByID(ctx context.Context, sliceID int64) (*entity.Slice, error) {
	s := dao.query.KnowledgeDocumentSlice
	slicePO, err := s.WithContext(ctx).Where(s.ID.Eq(sliceID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("get slice by id: %w", err)
	}
	return slicePo2Do(slicePO), nil
}

func (dao *SliceDAO) UpdateContent(ctx context.Context, sliceID int64, content, headingPath string) error {
	s := dao.query.KnowledgeDocumentSlice
	if _, err := s.WithContext(ctx).Where(s.ID.Eq(sliceID)).
		UpdateSimple(
			s.Content.Value(content),
			s.HeadingPath.Value(headingPath),
		); err != nil {
		return fmt.Errorf("update slice content: %w", err)
	}
	return nil
}

func (dao *SliceDAO) DeleteByID(ctx context.Context, sliceID int64) error {
	s := dao.query.KnowledgeDocumentSlice
	if _, err := s.WithContext(ctx).Where(s.ID.Eq(sliceID)).Updates(map[string]interface{}{"deleted_at": time.Now().UnixMilli()}); err != nil {
		return fmt.Errorf("delete slice by id: %w", err)
	}
	return nil
}

func (dao *SliceDAO) MaxSequence(ctx context.Context, documentID int64) (float64, error) {
	s := dao.query.KnowledgeDocumentSlice
	slicePO, err := s.WithContext(ctx).Where(s.DocumentID.Eq(documentID)).Order(s.Sequence.Desc()).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("max slice sequence: %w", err)
	}
	return slicePO.Sequence, nil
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
