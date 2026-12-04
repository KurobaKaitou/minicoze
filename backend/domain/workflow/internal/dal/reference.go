package dal

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"gorm.io/gorm"
)

func NewReferenceDAO(db *gorm.DB) *ReferenceDAO {
	return &ReferenceDAO{
		query: query.Use(db),
	}
}

type ReferenceDAO struct {
	query *query.Query
}

func (dao *ReferenceDAO) Replace(ctx context.Context, workflowID int64, refs []*entity.Reference) error {
	return dao.query.Transaction(func(tx *query.Query) error {
		r := tx.WorkflowReference
		if _, err := r.WithContext(ctx).Where(r.WorkflowID.Eq(workflowID)).Delete(); err != nil {
			return fmt.Errorf("clear workflow references %d: %w", workflowID, err)
		}
		if len(refs) == 0 {
			return nil
		}
		referPOs := slices.Transform(refs, referDo2Po)
		if err := r.WithContext(ctx).Create(referPOs...); err != nil {
			return fmt.Errorf("create workflow references %d: %w", workflowID, err)
		}
		return nil
	})
}

func (dao *ReferenceDAO) ListByWorkflowID(ctx context.Context, workflowID int64) ([]*entity.Reference, error) {
	referPOs, err := dao.query.WorkflowReference.WithContext(ctx).Where(dao.query.WorkflowReference.WorkflowID.Eq(workflowID)).Find()
	if err != nil {
		return nil, fmt.Errorf("list workflow references %d: %w", workflowID, err)
	}
	return slices.Transform(referPOs, referPo2Do), nil
}

func (dao *ReferenceDAO) ReplaceAgentRefs(ctx context.Context, agentID int64, refs []*entity.Reference) error {
	return dao.query.Transaction(func(tx *query.Query) error {
		r := tx.WorkflowReference
		if _, err := r.WithContext(ctx).Where(r.ReferAgentID.Eq(agentID)).Delete(); err != nil {
			return fmt.Errorf("clear agent references %d: %w", agentID, err)
		}
		if len(refs) == 0 {
			return nil
		}
		referPOs := slices.Transform(refs, referDo2Po)
		if err := r.WithContext(ctx).Create(referPOs...); err != nil {
			return fmt.Errorf("create agent references %d: %w", agentID, err)
		}
		return nil
	})
}

func (dao *ReferenceDAO) ClearAgentRefs(ctx context.Context, agentID int64) error {
	return dao.ReplaceAgentRefs(ctx, agentID, nil)
}

func (dao *ReferenceDAO) CountInbound(ctx context.Context, referWorkflowID int64) (int64, error) {
	r := dao.query.WorkflowReference
	count, err := r.WithContext(ctx).Where(r.ReferWorkflowID.Eq(referWorkflowID)).Count()
	if err != nil {
		return 0, fmt.Errorf("count workflow inbound references %d: %w", referWorkflowID, err)
	}
	return count, nil
}

func referDo2Po(referDO *entity.Reference) *model.WorkflowReference {
	return &model.WorkflowReference{
		ID:              referDO.ID,
		WorkflowID:      referDO.WorkflowID,
		ReferWorkflowID: referDO.ReferWorkflowID,
		ReferAgentID:    referDO.ReferAgentID,
		ReferType:       int16(referDO.ReferType),
	}
}

func referPo2Do(referPO *model.WorkflowReference) *entity.Reference {
	return &entity.Reference{
		ID:              referPO.ID,
		WorkflowID:      referPO.WorkflowID,
		ReferWorkflowID: referPO.ReferWorkflowID,
		ReferType:       entity.ReferenceType(referPO.ReferType),
		ReferAgentID:    referPO.ReferAgentID,
		CreatedAt:       referPO.CreatedAt,
	}
}
