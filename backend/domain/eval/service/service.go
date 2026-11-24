package service

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
)

type CreateDatasetParams struct {
	SpaceID      int64
	AgentID      int64
	TargetType   int16
	WorkflowID   int64
	Name         string
	Description  string
	CreatorID    int64
	Mode         int16 // 0/1 = 对话，2 = 检索
	KnowledgeIDs []int64
	Retrieval    *entity.RetrievalConfig
}

type UpdateDatasetParams struct {
	DatasetID   int64
	Name        string
	Description string
}

type ListDatasetsParams struct {
	SpaceID int64
	AgentID int64
}

type CreateCaseParams struct {
	DatasetID int64
	Input     string
	Expected  *entity.Expectation
	Scorers   []*entity.Scorer
	Weight    int16
	Source    entity.CaseSource
	SourceMsg int64
	Labels    []*entity.ChunkLabel
}

type UpdateCaseParams struct {
	CaseID   int64
	Input    *string
	Expected *entity.Expectation
	Scorers  []*entity.Scorer
	Weight   *int16
	Enabled  *bool
	Labels   []*entity.ChunkLabel
}

type CreateRunParams struct {
	SpaceID      int64
	DatasetID    int64
	AgentID      int64
	TargetType   int16
	WorkflowID   int64
	VersionID    int64
	Version      string
	JudgeModelID int64
	Config       *entity.RunConfig
	CaseTotal    int32
	Mode         int16
	MetricK      int32
	CreatorID    int64
}

type ScoreOutputParams struct {
	Scorers             []*entity.Scorer
	Question            string
	Answer              string
	Expected            *entity.Expectation
	DefaultJudgeModelID int64
}

type FinishRetrievalParams struct {
	LabeledTotal   int32
	MetricHit      int32
	ScoreSum       int32 // Σ 每 case 的 Score100
	MrrSum         int64
	RecallHitsSum  int64
	RecallTotalSum int64
	NDCGSum        int64
}

// ScoreOutcome 用例级裁决：score = 判分器均分；pass = 一票否决；reason = 各判分器依据拼接
type ScoreOutcome struct {
	Score  int
	Pass   bool
	Reason string
}

// JudgeClient llm_judge 的 LLM 能力契约，application 层实现注入（跨域取 modelmgr 不进 domain）
type JudgeClient interface {
	// Complete 以 system / user 两条消息调用指定模型的一次性补全，返回文本回复
	Complete(ctx context.Context, modelID int64, system, user string) (string, error)
}

type EvalService interface {
	CreateDataset(ctx context.Context, params CreateDatasetParams) (*entity.Dataset, error)
	UpdateDataset(ctx context.Context, params UpdateDatasetParams) (*entity.Dataset, error)
	DeleteDataset(ctx context.Context, datasetID int64) error
	GetDataset(ctx context.Context, datasetID int64) (*entity.Dataset, error)
	ListDatasets(ctx context.Context, params ListDatasetsParams) ([]*entity.Dataset, error)

	CreateCase(ctx context.Context, params CreateCaseParams) (*entity.Case, error)
	UpdateCase(ctx context.Context, params UpdateCaseParams) (*entity.Case, error)
	DeleteCase(ctx context.Context, caseID int64) error
	GetCase(ctx context.Context, caseID int64) (*entity.Case, error)
	ListCases(ctx context.Context, datasetID int64, enabledOnly bool) ([]*entity.Case, error)

	CreateRun(ctx context.Context, params CreateRunParams) (*entity.Run, error)
	GetRun(ctx context.Context, runID int64) (*entity.Run, error)
	ListRuns(ctx context.Context, datasetID int64, limit int) ([]*entity.Run, error)
	StepRunRunning(ctx context.Context, runID int64) error
	StepRunProgress(ctx context.Context, runID int64, casePassed, scoreSum, caseTotal int32) error
	FinishRun(ctx context.Context, runID int64, casePassed, scoreSum, caseTotal int32) error
	FailRun(ctx context.Context, runID int64, reason string) error
	CancelRun(ctx context.Context, runID int64) error
	MarkInterruptedRuns(ctx context.Context) (int64, error)
	CreateResult(ctx context.Context, resultDO *entity.Result) error
	ListResults(ctx context.Context, runID int64) ([]*entity.Result, error)

	ScoreOutput(ctx context.Context, params ScoreOutputParams) (ScoreOutcome, error)
	FinishRetrievalRun(ctx context.Context, runID int64, params FinishRetrievalParams) error

	ListResultsByRuns(ctx context.Context, runIDs []int64) (map[int64][]*entity.Result, error)
}
