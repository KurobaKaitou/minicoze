package repository

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/internal/dal"
	"gorm.io/gorm"
)

func NewMetaRepo(db *gorm.DB) MetaRepository {
	return dal.NewMetaDAO(db)
}

func NewDraftRepo(db *gorm.DB) DraftRepository {
	return dal.NewDraftDAO(db)
}

func NewSnapshotRepo(db *gorm.DB) SnapshotRepository {
	return dal.NewSnapshotDAO(db)
}

func NewReferenceRepo(db *gorm.DB) ReferenceRepository {
	return dal.NewReferenceDAO(db)
}

func NewVersionRepo(db *gorm.DB) VersionRepository {
	return dal.NewVersionDAO(db)
}

func NewExecutionRepo(db *gorm.DB) ExecutionRepository {
	return dal.NewExecutionDAO(db)
}

func NewNodeExecutionRepo(db *gorm.DB) NodeExecutionRepository {
	return dal.NewNodeExecutionDAO(db)
}

type MetaRepository interface {
	Create(ctx context.Context, meta *entity.Meta) error
	GetByID(ctx context.Context, workflowID int64) (*entity.Meta, error)
	List(ctx context.Context, spaceID int64, keyword string, offset, limit int) ([]*entity.Meta, int64, error)
	UpdateInfo(ctx context.Context, workflowID int64, name, description, iconURI string) error
	Delete(ctx context.Context, workflowID int64) error
	CascadeDelete(ctx context.Context, workflowID int64) error
}

type DraftRepository interface {
	Create(ctx context.Context, draft *entity.Draft) error
	GetByWorkflowID(ctx context.Context, workflowID int64) (*entity.Draft, error)
	// SaveWithSnapshot 单事务：插不可变快照 + 用 base_commit_id 做乐观锁推进草稿。
	// 冲突返回 error → 整个事务回滚，本次快照不留孤儿。
	SaveWithSnapshot(ctx context.Context, snapshot *entity.Snapshot) error
	Delete(ctx context.Context, workflowID int64) error
}

type SnapshotRepository interface {
	Create(ctx context.Context, snapshot *entity.Snapshot) error
	GetByCommitID(ctx context.Context, workflowID, commitID int64) (*entity.Snapshot, error)
	ListByWorkflowID(ctx context.Context, workflowID int64, limit int32) ([]*entity.Snapshot, error)
}

type VersionRepository interface {
	// CreateAndPublish 单事务：插版本行 + 回写 meta.latest_version（发布是一次原子操作）
	CreateAndPublish(ctx context.Context, version *entity.Version) error
	GetLatest(ctx context.Context, workflowID int64) (*entity.Version, error)
	ListByWorkflowID(ctx context.Context, workflowID int64) ([]*entity.Version, error)
	Delete(ctx context.Context, workflowID int64) error
}

type ReferenceRepository interface {
	// Replace 重写某工作流的出边（保存时按画布重算）
	Replace(ctx context.Context, workflowID int64, refs []*entity.Reference) error
	ListByWorkflowID(ctx context.Context, workflowID int64) ([]*entity.Reference, error)
	ReplaceAgentRefs(ctx context.Context, agentID int64, refs []*entity.Reference) error
	ClearAgentRefs(ctx context.Context, agentID int64) error
	// CountInbound 有多少工作流引用了它（删除前的引用检查）
	CountInbound(ctx context.Context, referWorkflowID int64) (int64, error)
}

type ExecutionRepository interface {
	Create(ctx context.Context, execution *entity.Execution) error
	Finish(ctx context.Context, executionID int64, status entity.ExecutionStatus, output *entity.JSONObject, errMsg string) (int64, error)
	GetByID(ctx context.Context, executionID int64) (*entity.Execution, error)

	MarkInterrupted(ctx context.Context) (int64, error)
}

type NodeExecutionRepository interface {
	NewRecorder(ctx context.Context, execution *entity.Execution, tracer executor.SpanTracer, nodeConfigs map[string]map[string]any, events executor.EventSink) executor.NodeSink
	ListByExecutionID(ctx context.Context, executionID int64) ([]*entity.NodeExecution, error)
}

type NodeSpanReader interface {
	ListByExecution(ctx context.Context, executionID int64) ([]*entity.SpanView, error)
}
