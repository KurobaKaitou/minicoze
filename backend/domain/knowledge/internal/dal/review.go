package dal

import (
	"context"
	"errors"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/internal/dal/query"
	"gorm.io/gorm"
)

type ReviewDAO struct {
	query *query.Query
}

func NewReviewDAO(db *gorm.DB) *ReviewDAO {
	return &ReviewDAO{query: query.Use(db)}
}

func (dao *ReviewDAO) GetByURI(ctx context.Context, knowledgeID int64, uri string) (*entity.Review, error) {
	r := dao.query.KnowledgeDocumentReview
	reviewPO, err := r.WithContext(ctx).Where(r.KnowledgeID.Eq(knowledgeID), r.URI.Eq(uri)).
		Order(r.ID.Desc()).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return reviewPo2Do(reviewPO), nil
}

func (dao *ReviewDAO) Upsert(ctx context.Context, reviewDO *entity.Review) error {
	return dao.query.Transaction(func(tx *query.Query) error {
		r := tx.KnowledgeDocumentReview
		existing, err := r.WithContext(ctx).
			Where(r.KnowledgeID.Eq(reviewDO.KnowledgeID), r.URI.Eq(reviewDO.URI)).
			Order(r.ID.Desc()).First()
		if errors.Is(err, gorm.ErrRecordNotFound) {
			reviewPO := reviewDo2Po(reviewDO)
			if err := r.WithContext(ctx).Create(reviewPO); err != nil {
				return fmt.Errorf("create review: %w", err)
			}
			reviewDO.ID = reviewPO.ID
			return nil
		}
		if err != nil {
			return fmt.Errorf("find review for upsert: %w", err)
		}
		reviewDO.ID = existing.ID
		if _, err := r.WithContext(ctx).Where(r.ID.Eq(existing.ID)).UpdateSimple(
			r.Name.Value(reviewDO.Name),
			r.FileExtension.Value(reviewDO.FileExtension),
			r.FormatType.Value(int16(reviewDO.FormatType)),
			r.Status.Value(int16(reviewDO.Status)),
			r.ChunkRespURI.Value(reviewDO.ChunkRespURI),
		); err != nil {
			return fmt.Errorf("update review: %w", err)
		}
		return nil
	})
}

func (dao *ReviewDAO) UpdateStatus(ctx context.Context, reviewID int64, status entity.ReviewStatus) error {
	r := dao.query.KnowledgeDocumentReview
	if _, err := r.WithContext(ctx).Where(r.ID.Eq(reviewID)).UpdateSimple(r.Status.Value(int16(status))); err != nil {
		return fmt.Errorf("update review status: %w", err)
	}
	return nil
}

func reviewPo2Do(reviewPO *model.KnowledgeDocumentReview) *entity.Review {
	return &entity.Review{
		ID:            reviewPO.ID,
		KnowledgeID:   reviewPO.KnowledgeID,
		SpaceID:       reviewPO.SpaceID,
		Name:          reviewPO.Name,
		FileExtension: reviewPO.FileExtension,
		URI:           reviewPO.URI,
		FormatType:    entity.FormatType(reviewPO.FormatType),
		Status:        entity.ReviewStatus(reviewPO.Status),
		ChunkRespURI:  reviewPO.ChunkRespURI,
		CreatorID:     reviewPO.CreatorID,
		CreatedAt:     reviewPO.CreatedAt,
		UpdatedAt:     reviewPO.UpdatedAt,
	}
}

func reviewDo2Po(reviewDO *entity.Review) *model.KnowledgeDocumentReview {
	return &model.KnowledgeDocumentReview{
		KnowledgeID:   reviewDO.KnowledgeID,
		SpaceID:       reviewDO.SpaceID,
		Name:          reviewDO.Name,
		FileExtension: reviewDO.FileExtension,
		URI:           reviewDO.URI,
		FormatType:    int16(reviewDO.FormatType),
		Status:        int16(reviewDO.Status),
		ChunkRespURI:  reviewDO.ChunkRespURI,
		CreatorID:     reviewDO.CreatorID,
	}
}
