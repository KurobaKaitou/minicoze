package entity

type RunStatus int16

const (
	RunStatusPending   RunStatus = 1
	RunStatusRunning   RunStatus = 2
	RunStatusCompleted RunStatus = 3
	RunStatusFailed    RunStatus = 4
	RunStatusCancelled RunStatus = 5
)

type ResultStatus int16

const (
	ResultStatusPassed  ResultStatus = 1
	ResultStatusFailed  ResultStatus = 2
	ResultStatusError   ResultStatus = 3
	ResultStatusSkipped ResultStatus = 4
)

type RunMode int16

type Run struct {
	ID             int64
	SpaceID        int64
	DatasetID      int64
	AgentID        int64
	VersionID      int64
	TargetType     DatasetTargetType
	WorkflowID     int64
	Version        string
	Status         RunStatus
	JudgeModelID   int64
	Config         *RunConfig
	CaseTotal      int32
	CasePassed     int32
	ScoreSum       int32
	Mode           DatasetMode
	MetricK        int32
	MetricHit      int32
	MrrSum         int64
	RecallHitsSum  int64
	RecallTotalSum int64
	NDCGSum        int64
	StartedAt      int64
	CompletedAt    int64
	FailedReason   string
	CreatorID      int64
	CreatedAt      int64
	UpdatedAt      int64
}

func (r *Run) HitRate() float64 {
	if r.CaseTotal <= 0 {
		return 0
	}
	return float64(r.MetricHit) / float64(r.CaseTotal)
}

func (r *Run) MRR() float64 {
	if r.CaseTotal <= 0 {
		return 0
	}
	return float64(r.MrrSum) / float64(r.CaseTotal) / 10000
}

func (r *Run) RecallRate() float64 {
	if r.RecallTotalSum <= 0 {
		return 0
	}
	return float64(r.RecallHitsSum) / float64(r.RecallTotalSum)
}

func (r *Run) NDCGAvg() float64 {
	if r.CaseTotal <= 0 {
		return 0
	}
	return float64(r.NDCGSum) / float64(r.CaseTotal) / 10000
}

func (r *Run) PassRate() float64 {
	if r.CaseTotal <= 0 {
		return 0
	}
	return float64(r.CasePassed) / float64(r.CaseTotal)
}

func (r *Run) AvgScore() float64 {
	if r.CaseTotal <= 0 {
		return 0
	}
	return float64(r.ScoreSum) / float64(r.CaseTotal)
}

func (r *Run) Finished() bool {
	return r.Status == RunStatusCompleted || r.Status == RunStatusFailed || r.Status == RunStatusCancelled
}

type Result struct {
	ID                  int64
	RunID               int64
	CaseID              int64
	WorkflowExecutionID int64
	Status              int16
	Score               int16
	Reason              string
	Output              string
	ChatRunID           int64
	LatencyMs           int64
	PromptTokens        int64
	CompletionTokens    int64
	Cost                int64
	HitRank             *int32          // 首个相关 chunk 名次；NULL=未评测/未标注，0=未命中，>0=命中
	NDCG                *int32          // 万分比（0..10000）；NULL = 不适用
	Retrieved           []*RetrievalHit // top-k 快照
	RecallHits          int32
	RecallTotal         int32
	CreatedAt           int64

	CaseInput string // 报告接口回填, 不落库
}
