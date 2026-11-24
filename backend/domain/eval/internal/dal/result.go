package dal

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"gorm.io/gorm"
)

func NewResultDAO(db *gorm.DB) *ResultDAO {
	return &ResultDAO{
		query: query.Use(db),
	}
}

type ResultDAO struct {
	query *query.Query
}

func (dao *ResultDAO) ListByRunIDs(ctx context.Context, runIDs []int64) (map[int64][]*entity.Result, error) {
	resultPOs, err := dao.query.EvalResult.WithContext(ctx).
		Where(dao.query.EvalResult.RunID.In(runIDs...)).
		Order(dao.query.EvalResult.ID.Asc()).
		Find()
	if err != nil {
		return nil, fmt.Errorf("list results by run ids: %w", err)
	}
	return slices.GroupBy(resultPOs, func(resultPO *model.EvalResult) (int64, *entity.Result) {
		return resultPO.RunID, resultPo2Do(resultPO)
	}), nil
}

func (dao *ResultDAO) Create(ctx context.Context, resultDO *entity.Result) error {
	resultPO := resultDo2Po(resultDO)
	if err := dao.query.EvalResult.WithContext(ctx).Create(resultPO); err != nil {
		return fmt.Errorf("create eval result: %w", err)
	}
	resultDO.ID = resultPO.ID
	resultDO.CreatedAt = resultPO.CreatedAt
	return nil
}

func (dao *ResultDAO) ListByRun(ctx context.Context, runID int64) ([]*entity.Result, error) {
	resultPOs, err := dao.query.EvalResult.WithContext(ctx).
		Where(dao.query.EvalResult.RunID.Eq(runID)).
		Order(dao.query.EvalResult.ID.Desc()).
		Find()
	if err != nil {
		return nil, fmt.Errorf("list results: %w", err)
	}
	return slices.Transform(resultPOs, resultPo2Do), nil
}

func resultDo2Po(resultDO *entity.Result) *model.EvalResult {
	resultPO := &model.EvalResult{
		ID:                  resultDO.ID,
		RunID:               resultDO.RunID,
		CaseID:              resultDO.CaseID,
		WorkflowExecutionID: resultDO.WorkflowExecutionID,
		Status:              resultDO.Status,
		Score:               resultDO.Score,
		Reason:              resultDO.Reason,
		Output:              resultDO.Output,
		ChatRunID:           resultDO.ChatRunID,
		LatencyMs:           resultDO.LatencyMs,
		PromptTokens:        resultDO.PromptTokens,
		CompletionTokens:    resultDO.CompletionTokens,
		Cost:                resultDO.Cost,
		HitRank:             -1,
		Ndcg:                -1,
		RecallHits:          resultDO.RecallHits,
		RecallTotal:         resultDO.RecallTotal,
		Retrieved:           resultDO.Retrieved,
	}
	if resultDO.HitRank != nil {
		resultPO.HitRank = int16(*resultDO.HitRank)
	}
	if resultDO.NDCG != nil {
		resultPO.Ndcg = *resultDO.NDCG
	}
	return resultPO
}

func resultPo2Do(resultPO *model.EvalResult) *entity.Result {
	resultDO := &entity.Result{
		ID:                  resultPO.ID,
		RunID:               resultPO.RunID,
		CaseID:              resultPO.CaseID,
		WorkflowExecutionID: resultPO.WorkflowExecutionID,
		Status:              resultPO.Status,
		Score:               resultPO.Score,
		Reason:              resultPO.Reason,
		Output:              resultPO.Output,
		ChatRunID:           resultPO.ChatRunID,
		LatencyMs:           resultPO.LatencyMs,
		PromptTokens:        resultPO.PromptTokens,
		CompletionTokens:    resultPO.CompletionTokens,
		Cost:                resultPO.Cost,
		RecallHits:          resultPO.RecallHits,
		RecallTotal:         resultPO.RecallTotal,
		Retrieved:           resultPO.Retrieved,
		CreatedAt:           resultPO.CreatedAt,
	}
	if resultPO.HitRank >= 0 {
		resultDO.HitRank = new(int32(resultPO.HitRank))
	}
	if resultPO.Ndcg >= 0 {
		resultDO.NDCG = new(resultPO.Ndcg)
	}
	return resultDO
}
