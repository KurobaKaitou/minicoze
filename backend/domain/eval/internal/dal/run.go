package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewRunDAO(db *gorm.DB) *RunDAO {
	return &RunDAO{
		query: query.Use(db),
	}
}

type RunDAO struct {
	query *query.Query
}

func (dao *RunDAO) Create(ctx context.Context, runDO *entity.Run) error {
	runPO := runDo2Po(runDO)
	if err := dao.query.EvalRun.WithContext(ctx).Create(runPO); err != nil {
		return fmt.Errorf("create eval run: %w", err)
	}
	runDO.ID = runPO.ID
	runDO.CreatedAt = runPO.CreatedAt
	runDO.UpdatedAt = runPO.UpdatedAt
	return nil
}

func (dao *RunDAO) GetByID(ctx context.Context, runID int64) (*entity.Run, error) {
	runPO, err := dao.query.EvalRun.WithContext(ctx).Where(dao.query.EvalRun.ID.Eq(runID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errorx.New(errno.ErrEvalRunNotFoundCode)
	}
	if err != nil {
		return nil, fmt.Errorf("get eval run %d: %w", runID, err)
	}
	return runPo2Do(runPO), nil
}

func (dao *RunDAO) ListByDataset(ctx context.Context, datasetID int64, limit int) ([]*entity.Run, error) {
	if limit <= 0 {
		limit = 20
	}
	r := dao.query.EvalRun
	runPOs, err := r.WithContext(ctx).Where(r.DatasetID.Eq(datasetID)).Order(r.ID.Desc()).Limit(limit).Find()
	if err != nil {
		return nil, fmt.Errorf("list eval runs: %w", err)
	}
	return slices.Transform(runPOs, runPo2Do), nil
}

func (dao *RunDAO) StepRunning(ctx context.Context, runID int64) error {
	r := dao.query.EvalRun
	_, err := r.WithContext(ctx).Where(r.ID.Eq(runID)).
		UpdateSimple(r.Status.Value(int16(entity.RunStatusRunning)), r.StartedAt.Value(time.Now().UnixMilli()))
	return err
}

func (dao *RunDAO) StepProgress(ctx context.Context, runID int64, casePassed, scoreSum, caseTotal int32) error {
	r := dao.query.EvalRun
	_, err := r.WithContext(ctx).Where(r.ID.Eq(runID)).
		Where(r.ID.Eq(runID), r.Status.In(int16(entity.RunStatusPending), int16(entity.RunStatusRunning))).
		UpdateSimple(r.CasePassed.Value(casePassed), r.ScoreSum.Value(scoreSum), r.CaseTotal.Value(caseTotal))
	return err
}

func (dao *RunDAO) Finish(ctx context.Context, runID int64, casePassed, scoreSum, caseTotal int32) error {
	r := dao.query.EvalRun
	_, err := r.WithContext(ctx).Where(r.ID.Eq(runID), r.Status.In(int16(entity.RunStatusPending), int16(entity.RunStatusRunning))).
		UpdateSimple(
			r.Status.Value(int16(entity.RunStatusCompleted)),
			r.CasePassed.Value(casePassed),
			r.ScoreSum.Value(scoreSum),
			r.CaseTotal.Value(caseTotal),
			r.CompletedAt.Value(time.Now().UnixMilli()),
		)
	return err
}

func (dao *RunDAO) Fail(ctx context.Context, runID int64, reason string) error {
	r := dao.query.EvalRun
	_, err := r.WithContext(ctx).
		Where(r.ID.Eq(runID), r.Status.In(int16(entity.RunStatusPending), int16(entity.RunStatusRunning))).
		UpdateSimple(
			r.Status.Value(int16(entity.RunStatusFailed)),
			r.FailedReason.Value(reason),
			r.CompletedAt.Value(time.Now().UnixMilli()),
		)
	return err
}

func (dao *RunDAO) Cancel(ctx context.Context, runID int64) error {
	r := dao.query.EvalRun
	res, err := r.WithContext(ctx).Where(r.ID.Eq(runID), r.Status.In(int16(entity.RunStatusPending), int16(entity.RunStatusRunning))).UpdateSimple(
		r.Status.Value(int16(entity.RunStatusCancelled)),
		r.CompletedAt.Value(time.Now().UnixMilli()),
	)
	if err != nil {
		return err
	}
	if res.RowsAffected == 0 {
		return errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", fmt.Sprintf("eval run %d is not pending or running", runID)))
	}
	return nil
}

func (dao *RunDAO) MarkInterrupted(ctx context.Context) (int64, error) {
	r := dao.query.EvalRun
	res, err := r.WithContext(ctx).Where(r.Status.In(int16(entity.RunStatusPending), int16(entity.RunStatusRunning))).UpdateSimple(
		r.Status.Value(int16(entity.RunStatusFailed)),
		r.FailedReason.Value("服务重启中断"),
		r.CompletedAt.Value(time.Now().UnixMilli()),
	)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected, nil
}

func (dao *RunDAO) FinishRetrieval(ctx context.Context, runDO *entity.Run) error {
	runPO := runDo2Po(runDO)
	r := dao.query.EvalRun
	res, err := r.WithContext(ctx).
		Where(r.ID.Eq(runDO.ID), r.Status.In(int16(entity.RunStatusPending), int16(entity.RunStatusRunning))).
		Select(r.Status, r.CaseTotal, r.CasePassed, r.ScoreSum, r.MetricHit, r.MrrSum, r.RecallHitsSum, r.RecallTotalSum, r.NdcgSum, r.CompletedAt, r.UpdatedAt).
		Updates(runPO)
	if err != nil {
		return err
	}
	if res.RowsAffected == 0 {
		return fmt.Errorf("run is not pending or running")
	}
	return nil
}

func runDo2Po(runDO *entity.Run) *model.EvalRun {
	return &model.EvalRun{
		ID:             runDO.ID,
		SpaceID:        runDO.SpaceID,
		DatasetID:      runDO.DatasetID,
		AgentID:        runDO.AgentID,
		VersionID:      runDO.VersionID,
		WorkflowID:     runDO.WorkflowID,
		TargetType:     int16(runDO.TargetType),
		Version:        runDO.Version,
		Status:         int16(runDO.Status),
		JudgeModelID:   runDO.JudgeModelID,
		Config:         runDO.Config,
		CaseTotal:      runDO.CaseTotal,
		CasePassed:     runDO.CasePassed,
		ScoreSum:       runDO.ScoreSum,
		Mode:           int16(runDO.Mode),
		MetricK:        runDO.MetricK,
		MetricHit:      runDO.MetricHit,
		MrrSum:         runDO.MrrSum,
		RecallHitsSum:  runDO.RecallHitsSum,
		RecallTotalSum: runDO.RecallTotalSum,
		NdcgSum:        runDO.NDCGSum,
		StartedAt:      runDO.StartedAt,
		CompletedAt:    runDO.CompletedAt,
		FailedReason:   runDO.FailedReason,
		CreatorID:      runDO.CreatorID,
	}
}

func runPo2Do(runPO *model.EvalRun) *entity.Run {
	return &entity.Run{
		ID:             runPO.ID,
		SpaceID:        runPO.SpaceID,
		DatasetID:      runPO.DatasetID,
		AgentID:        runPO.AgentID,
		VersionID:      runPO.VersionID,
		WorkflowID:     runPO.WorkflowID,
		TargetType:     entity.DatasetTargetType(runPO.TargetType),
		Version:        runPO.Version,
		Status:         entity.RunStatus(runPO.Status),
		JudgeModelID:   runPO.JudgeModelID,
		Config:         runPO.Config,
		CaseTotal:      runPO.CaseTotal,
		CasePassed:     runPO.CasePassed,
		ScoreSum:       runPO.ScoreSum,
		Mode:           entity.DatasetMode(runPO.Mode),
		MetricK:        runPO.MetricK,
		MetricHit:      runPO.MetricHit,
		MrrSum:         runPO.MrrSum,
		RecallHitsSum:  runPO.RecallHitsSum,
		RecallTotalSum: runPO.RecallTotalSum,
		NDCGSum:        runPO.NdcgSum,
		StartedAt:      runPO.StartedAt,
		CompletedAt:    runPO.CompletedAt,
		FailedReason:   runPO.FailedReason,
		CreatorID:      runPO.CreatorID,
		CreatedAt:      runPO.CreatedAt,
		UpdatedAt:      runPO.UpdatedAt,
	}
}
