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

type Run struct {
	ID           int64
	SpaceID      int64
	DatasetID    int64
	AgentID      int64
	VersionID    int64
	Version      string
	Status       RunStatus
	JudgeModelID int64
	Config       *RunConfig
	CaseTotal    int32
	CasePassed   int32
	ScoreSum     int32
	StartedAt    int64
	CompletedAt  int64
	FailedReason string
	CreatorID    int64
	CreatedAt    int64
	UpdatedAt    int64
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
	ID               int64
	RunID            int64
	CaseID           int64
	Status           int16
	Score            int16
	Reason           string
	Output           string
	ChatRunID        int64
	LatencyMs        int64
	PromptTokens     int64
	CompletionTokens int64
	Cost             int64
	CreatedAt        int64

	CaseInput string // 报告接口回填, 不落库
}
