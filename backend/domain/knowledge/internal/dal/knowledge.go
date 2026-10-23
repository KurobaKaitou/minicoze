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
	"gorm.io/gorm"
)

func NewKnowledgeDAO(db *gorm.DB) *KnowledgeDAO {
	return &KnowledgeDAO{
		query: query.Use(db),
	}
}

type KnowledgeDAO struct {
	query *query.Query
}

func (dao *KnowledgeDAO) MarkDropped(ctx context.Context, knowledgeID int64) error {
	if _, err := dao.query.Knowledge.WithContext(ctx).Unscoped().
		Where(dao.query.Knowledge.ID.Eq(knowledgeID)).
		UpdateSimple(dao.query.Knowledge.Status.Value(int16(entity.KnowledgeStatusDropped))); err != nil {
		return fmt.Errorf("mark knowledge dropped: %w", err)
	}
	return nil
}

func (dao *KnowledgeDAO) ListDropped(ctx context.Context, staleBefore int64, limit int) ([]int64, error) {
	if limit <= 0 {
		limit = 100
	}
	k := dao.query.Knowledge
	ids := make([]int64, 0)
	if err := k.WithContext(ctx).Unscoped().
		Where(k.Status.Eq(int16(entity.KnowledgeStatusInvalid)), k.DeletedAt.IsNotNull(), k.UpdatedAt.Lt(staleBefore)).
		Order(k.UpdatedAt.Asc()).
		Limit(limit).
		Select(k.ID).
		Scan(&ids); err != nil {
		return nil, fmt.Errorf("list dropped knowledge: %w", err)
	}
	return ids, nil
}

func (dao *KnowledgeDAO) Create(ctx context.Context, knowledgeDO *entity.Knowledge) error {
	knowledgePO := knowledgeDo2Po(knowledgeDO)
	if err := dao.query.Knowledge.WithContext(ctx).Create(knowledgePO); err != nil {
		return fmt.Errorf("create knowledge: %w", err)
	}
	knowledgeDO.ID = knowledgePO.ID
	return nil
}

func (dao *KnowledgeDAO) GetByID(ctx context.Context, knowledgeID int64) (*entity.Knowledge, error) {
	knowledgePO, err := dao.query.Knowledge.WithContext(ctx).Where(dao.query.Knowledge.ID.Eq(knowledgeID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errorx.New(errno.ErrKnowledgeNotFoundCode)
	}
	if err != nil {
		return nil, fmt.Errorf("get knowledge: %w", err)
	}
	return knowledgePo2Do(knowledgePO), nil
}

func (dao *KnowledgeDAO) ListBySpace(ctx context.Context, spaceID int64, keyword string) ([]*entity.Knowledge, error) {
	q := dao.query.Knowledge.WithContext(ctx).Where(
		dao.query.Knowledge.SpaceID.Eq(spaceID),
	)
	if keyword != "" {
		q = q.Where(dao.query.Knowledge.Name.Like("%" + keyword + "%"))
	}
	knowledgePOs, err := q.Order(dao.query.Knowledge.UpdatedAt.Desc()).Find()
	if err != nil {
		return nil, fmt.Errorf("list knowledge: %w", err)
	}
	return slices.Transform(knowledgePOs, knowledgePo2Do), nil
}

func (dao *KnowledgeDAO) Update(ctx context.Context, knowledgeID int64, name, description, iconURI string, status int16) error {
	_, err := dao.query.Knowledge.WithContext(ctx).
		Where(dao.query.Knowledge.ID.Eq(knowledgeID)).
		Select(
			dao.query.Knowledge.Name,
			dao.query.Knowledge.Description,
			dao.query.Knowledge.IconURI,
			dao.query.Knowledge.Status,
			dao.query.Knowledge.UpdatedAt,
		).
		Updates(&model.Knowledge{Name: name, Description: description, IconURI: iconURI, Status: status, UpdatedAt: time.Now().UnixMilli()})
	if err != nil {
		return fmt.Errorf("update knowledge: %w", err)
	}
	return nil
}

func (dao *KnowledgeDAO) Delete(ctx context.Context, knowledgeID int64) error {
	return dao.query.Transaction(func(tx *query.Query) error {
		now := time.Now().UnixMilli()
		if _, err := tx.KnowledgeDocumentSlice.WithContext(ctx).
			Where(tx.KnowledgeDocumentSlice.KnowledgeID.Eq(knowledgeID)).
			Updates(map[string]interface{}{"deleted_at": now}); err != nil {
			return fmt.Errorf("delete knowledge slice: %w", err)
		}
		if _, err := tx.KnowledgeDocument.WithContext(ctx).
			Where(tx.KnowledgeDocument.KnowledgeID.Eq(knowledgeID)).
			Updates(map[string]interface{}{"deleted_at": now}); err != nil {
			return fmt.Errorf("delete knowledge document: %w", err)
		}
		if _, err := tx.Knowledge.WithContext(ctx).
			Where(tx.Knowledge.ID.Eq(knowledgeID)).
			Updates(map[string]interface{}{"deleted_at": now, "status": int16(entity.KnowledgeStatusInvalid)}); err != nil {
			return fmt.Errorf("delete knowledge: %w", err)
		}
		return nil
	})
}

func (dao *DocumentDAO) SetStatus(ctx context.Context, documentID int64, status int16) error {
	if _, err := dao.query.KnowledgeDocument.WithContext(ctx).
		Where(dao.query.KnowledgeDocument.ID.Eq(documentID)).
		UpdateSimple(dao.query.KnowledgeDocument.Status.Value(status)); err != nil {
		return fmt.Errorf("set document status:%w", err)
	}
	return nil
}

func knowledgeDo2Po(knowledgeDO *entity.Knowledge) *model.Knowledge {
	return &model.Knowledge{
		Name:        knowledgeDO.Name,
		CreatorID:   knowledgeDO.CreatorID,
		SpaceID:     knowledgeDO.SpaceID,
		Status:      int16(knowledgeDO.Status),
		Description: knowledgeDO.Description,
		IconURI:     knowledgeDO.IconURI,
		FormatType:  int16(knowledgeDO.FormatType),
	}
}

func knowledgePo2Do(knowledgePO *model.Knowledge) *entity.Knowledge {
	return &entity.Knowledge{
		ID:          knowledgePO.ID,
		Name:        knowledgePO.Name,
		CreatorID:   knowledgePO.CreatorID,
		SpaceID:     knowledgePO.SpaceID,
		Status:      entity.KnowledgeStatus(knowledgePO.Status),
		Description: knowledgePO.Description,
		IconURI:     knowledgePO.IconURI,
		FormatType:  entity.FormatType(knowledgePO.FormatType),
		CreatedAt:   knowledgePO.CreatedAt,
		UpdatedAt:   knowledgePO.UpdatedAt,
	}
}
