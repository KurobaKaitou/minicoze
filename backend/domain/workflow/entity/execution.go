package entity

import (
	"encoding/json"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
)

type JSONObject map[string]any

func (o JSONObject) MarshalJSON() ([]byte, error) {
	if o == nil {
		return []byte("{}"), nil
	}
	return json.Marshal(map[string]any(o))
}

func (o *JSONObject) UnmarshalJSON(data []byte) error {
	if o == nil {
		return nil
	}
	if string(data) == "null" {
		*o = JSONObject{}
		return nil
	}
	return json.Unmarshal(data, (*map[string]any)(o))
}

type ExecutionKind int16

const (
	ExecutionKindTrial  ExecutionKind = 1
	ExecutionKindFormal ExecutionKind = 2
	ExecutionKindEval   ExecutionKind = 3
)

type ExecutionStatus int16

const (
	ExecutionStatusRunning   ExecutionStatus = 1
	ExecutionStatusSuccess   ExecutionStatus = 2
	ExecutionStatusFailed    ExecutionStatus = 3
	ExecutionStatusCancelled ExecutionStatus = 4
)

type NodeExec int16

const (
	NodeExecRunning NodeExec = 1
	NodeExecSuccess NodeExec = 2
	NodeExecFailed  NodeExec = 3
	NodeExecSkipped NodeExec = 4
)

type Execution struct {
	ID              int64
	SpaceID         int64
	WorkflowID      int64
	CommitID        int64
	Kind            ExecutionKind
	Status          ExecutionStatus
	RootExecutionID int64
	ParentNodeID    string
	Input           JSONObject
	Output          JSONObject
	Error           string
	CreatorID       int64
	StartedAt       int64
	FinishedAt      int64
	CreatedAt       int64
}

type NodeExecution struct {
	ID                 int64
	ExecutionID        int64
	RootExecutionID    int64
	WorkflowID         int64
	NodeID             string
	NodeType           executor.NodeType
	Seq                int32
	ParentNodeID       string
	CompositeNodeIndex int32
	Status             NodeExec
	Input              JSONObject
	Output             JSONObject
	Error              string
	PromptTokens       int64
	CompletionTokens   int64
	Cost               int64
	StartedAt          int64
	FinishedAt         int64
	CreatedAt          int64
}
