package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewExecutionDAO(db *gorm.DB) *ExecutionDAO {
	return &ExecutionDAO{
		query: query.Use(db),
	}
}

type ExecutionDAO struct {
	query *query.Query
}

func (dao *ExecutionDAO) Create(ctx context.Context, execution *entity.Execution) error {
	executionPO := executionDo2Po(execution)
	if err := dao.query.WorkflowExecution.WithContext(ctx).Create(executionPO); err != nil {
		return fmt.Errorf("create workflow execution failed: %w", err)
	}
	execution.ID = executionPO.ID
	execution.CreatedAt = executionPO.CreatedAt
	return nil
}

func (dao *ExecutionDAO) Finish(ctx context.Context, executionID int64, status entity.ExecutionStatus, output *entity.JSONObject, errMsg string) (int64, error) {
	e := dao.query.WorkflowExecution
	now := time.Now().UnixMilli()
	updates := map[string]any{
		"status":      status,
		"finished_at": now,
	}
	if output != nil {
		updates["output"] = output
	}
	if errMsg != "" {
		updates["error"] = errMsg
	}
	res, err := e.WithContext(ctx).Where(e.ID.Eq(executionID), e.Status.Eq(int16(entity.ExecutionStatusRunning))).Updates(updates)
	if err != nil {
		return 0, fmt.Errorf("finish workflow execution failed %d: %w", executionID, err)
	}
	if res.RowsAffected == 0 {
		return 0, errorx.New(errno.ErrWorkflowInvalidParamsCode,
			errorx.KV("msg", fmt.Sprintf("execution %d is not running", executionID)))
	}
	return now, nil
}

func (dao *ExecutionDAO) GetByID(ctx context.Context, executionID int64) (*entity.Execution, error) {
	e := dao.query.WorkflowExecution
	executionPO, err := e.WithContext(ctx).Where(e.ID.Eq(executionID)).First()
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, errorx.New(errno.ErrWorkflowExecutionNotFoundCode)
		}
		return nil, fmt.Errorf("get workflow execution failed %d: %w", executionID, err)
	}
	return executionPo2Do(executionPO), nil
}

func (dao *ExecutionDAO) MarkInterrupted(ctx context.Context) (int64, error) {
	e := dao.query.WorkflowExecution
	res, err := e.WithContext(ctx).Where(e.Status.Eq(int16(entity.ExecutionStatusRunning))).
		UpdateSimple(
			e.Status.Value(int16(entity.ExecutionStatusFailed)),
			e.Error.Value("interrupted by restart"),
			e.FinishedAt.Value(time.Now().UnixMilli()),
		)
	if err != nil {
		return 0, fmt.Errorf("mark interrupted executions: %w", err)
	}
	return res.RowsAffected, nil
}

func executionDo2Po(executionDO *entity.Execution) *model.WorkflowExecution {
	return &model.WorkflowExecution{
		SpaceID:         executionDO.SpaceID,
		WorkflowID:      executionDO.WorkflowID,
		CommitID:        executionDO.CommitID,
		Kind:            int16(executionDO.Kind),
		Status:          int16(executionDO.Status),
		Input:           ptr.Of(executionDO.Input),
		Output:          ptr.Of(executionDO.Output),
		RootExecutionID: executionDO.RootExecutionID,
		ParentNodeID:    executionDO.ParentNodeID,
		Error:           executionDO.Error,
		CreatorID:       executionDO.CreatorID,
		StartedAt:       executionDO.StartedAt,
		FinishedAt:      executionDO.FinishedAt,
	}
}

func executionPo2Do(executionPO *model.WorkflowExecution) *entity.Execution {
	return &entity.Execution{
		ID:              executionPO.ID,
		SpaceID:         executionPO.SpaceID,
		WorkflowID:      executionPO.WorkflowID,
		CommitID:        executionPO.CommitID,
		Kind:            entity.ExecutionKind(executionPO.Kind),
		Status:          entity.ExecutionStatus(executionPO.Status),
		RootExecutionID: executionPO.RootExecutionID,
		ParentNodeID:    executionPO.ParentNodeID,
		Input:           ptr.From(executionPO.Input),
		Output:          ptr.From(executionPO.Output),
		Error:           executionPO.Error,
		CreatorID:       executionPO.CreatorID,
		StartedAt:       executionPO.StartedAt,
		FinishedAt:      executionPO.FinishedAt,
		CreatedAt:       executionPO.CreatedAt,
	}
}
