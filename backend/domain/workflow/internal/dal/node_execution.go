package dal

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func NewNodeExecutionDAO(db *gorm.DB) *NodeExecutionDAO {
	return &NodeExecutionDAO{
		query: query.Use(db),
	}
}

type NodeExecutionDAO struct {
	query *query.Query
}

// Upsert 一个画布节点一行：NodeStart 插入（status running），NodeEnd 走 ON CONFLICT 更新。
// ⚠️ DoUpdates 列清单必须覆盖 NodeEnd 会填的每一个字段 —— 漏一列就是静默丢数据
// （踩过两次：prompt/completion_tokens、cost）。加字段时同步这里。
func (dao *NodeExecutionDAO) Upsert(ctx context.Context, nodeExecDO *entity.NodeExecution) error {
	nodeExecPO := nodeExecDo2Po(nodeExecDO)
	if err := dao.query.NodeExecution.WithContext(ctx).Clauses(clause.OnConflict{
		Columns: []clause.Column{{Name: "execution_id"}, {Name: "seq"}},
		DoUpdates: clause.AssignmentColumns([]string{
			"status", "output", "error", "finished_at", "prompt_tokens", "completion_tokens", "cost",
		}),
	}).Create(nodeExecPO); err != nil {
		return fmt.Errorf("upsert node execution %s#%d: %w", nodeExecDO.NodeID, nodeExecDO.Seq, err)
	}
	nodeExecDO.ID = nodeExecPO.ID
	return nil
}

func (dao *NodeExecutionDAO) ListByExecutionID(ctx context.Context, executionID int64) ([]*entity.NodeExecution, error) {
	n := dao.query.NodeExecution
	nodeExecPOs, err := n.WithContext(ctx).Where(n.ExecutionID.Eq(executionID)).Order(n.Seq.Asc()).Find()
	if err != nil {
		return nil, fmt.Errorf("list node execution %d: %w", executionID, err)
	}
	return slices.Transform(nodeExecPOs, nodeExecPo2Do), nil
}

func nodeExecDo2Po(nodeExecDO *entity.NodeExecution) *model.NodeExecution {
	return &model.NodeExecution{
		ExecutionID:        nodeExecDO.ExecutionID,
		RootExecutionID:    nodeExecDO.RootExecutionID,
		WorkflowID:         nodeExecDO.WorkflowID,
		NodeID:             nodeExecDO.NodeID,
		NodeType:           string(nodeExecDO.NodeType),
		Seq:                nodeExecDO.Seq,
		ParentNodeID:       nodeExecDO.ParentNodeID,
		CompositeNodeIndex: nodeExecDO.CompositeNodeIndex,
		Status:             int16(nodeExecDO.Status),
		Input:              ptr.Of(nodeExecDO.Input),
		Output:             ptr.Of(nodeExecDO.Output),
		Error:              nodeExecDO.Error,
		PromptTokens:       nodeExecDO.PromptTokens,
		CompletionTokens:   nodeExecDO.CompletionTokens,
		Cost:               nodeExecDO.Cost,
		StartedAt:          nodeExecDO.StartedAt,
		FinishedAt:         nodeExecDO.FinishedAt,
	}
}

func nodeExecPo2Do(nodeExecPO *model.NodeExecution) *entity.NodeExecution {
	return &entity.NodeExecution{
		ID:                 nodeExecPO.ID,
		ExecutionID:        nodeExecPO.ExecutionID,
		RootExecutionID:    nodeExecPO.RootExecutionID,
		WorkflowID:         nodeExecPO.WorkflowID,
		NodeID:             nodeExecPO.NodeID,
		NodeType:           nodeExecPO.NodeType,
		Seq:                nodeExecPO.Seq,
		ParentNodeID:       nodeExecPO.ParentNodeID,
		CompositeNodeIndex: nodeExecPO.CompositeNodeIndex,
		Status:             entity.NodeExec(nodeExecPO.Status),
		Input:              ptr.From(nodeExecPO.Input),
		Output:             ptr.From(nodeExecPO.Output),
		Error:              nodeExecPO.Error,
		PromptTokens:       nodeExecPO.PromptTokens,
		CompletionTokens:   nodeExecPO.CompletionTokens,
		Cost:               nodeExecPO.Cost,
		StartedAt:          nodeExecPO.StartedAt,
		FinishedAt:         nodeExecPO.FinishedAt,
		CreatedAt:          nodeExecPO.CreatedAt,
	}
}
