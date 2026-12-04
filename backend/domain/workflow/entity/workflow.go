package entity

type SnapshotKind int16

const (
	SnapshotKindSave    SnapshotKind = 1
	SnapshotKindTestRun SnapshotKind = 2
	SnapshotKindPublish SnapshotKind = 3
)

type ReferenceType int16

const (
	ReferenceTypeSubWorkflow ReferenceType = 1
	ReferenceTypeAgentTool   ReferenceType = 2
)

type Canvas = JSONObject

type Meta struct {
	ID            int64
	SpaceID       int64
	CreatorID     int64
	Name          string
	Description   string
	IconURI       string
	LatestVersion string
	CreatedAt     int64
	UpdatedAt     int64
}

type Draft struct {
	ID         int64
	WorkflowID int64
	CommitID   int64
	Schema     Canvas
	CreatorID  int64
	CreatedAt  int64
	UpdatedAt  int64
}

type Snapshot struct {
	ID           int64
	WorkflowID   int64
	CommitID     int64
	BaseCommitID int64
	Schema       Canvas
	Message      string
	Kind         SnapshotKind
	CreatorID    int64
	CreatedAt    int64
}

type Version struct {
	ID          int64
	WorkflowID  int64
	Version     string
	CommitID    int64
	Schema      Canvas
	Description string
	CreatorID   int64
	CreatedAt   int64
}

type Reference struct {
	ID              int64
	WorkflowID      int64
	ReferAgentID    int64
	ReferWorkflowID int64
	ReferType       ReferenceType
	CreatedAt       int64
}
