package service

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/repository"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/pagination"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

type Components struct {
	DraftRepo         repository.DraftRepository
	MetaRepo          repository.MetaRepository
	ReferenceRepo     repository.ReferenceRepository
	SnapshotRepo      repository.SnapshotRepository
	VersionRepo       repository.VersionRepository
	ExecutionRepo     repository.ExecutionRepository
	NodeExecutionRepo repository.NodeExecutionRepository
	Executor          executor.Executor
	IDGen             idgen.IDGenerator
}

func NewWorkflowDomain(ctx context.Context, c *Components) WorkflowService {
	return &serviceImpl{
		Components: c,
	}
}

type serviceImpl struct {
	*Components
}

const (
	maxPublishRetries = 2
	maxCanvasBytes    = 2 << 20
)

func (s *serviceImpl) CreateWorkflow(ctx context.Context, params CreateWorkflowParams) (*entity.Meta, error) {
	if params.SpaceID <= 0 {
		return nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "space id is required"))
	}
	name := params.Name
	if name == "" {
		return nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "name is required"))
	}
	metaDO := &entity.Meta{
		SpaceID:     params.SpaceID,
		CreatorID:   params.CreatorID,
		Name:        name,
		Description: params.Description,
		IconURI:     params.IconURI,
	}
	if err := s.MetaRepo.Create(ctx, metaDO); err != nil {
		return nil, err
	}
	draftDO := &entity.Draft{
		WorkflowID: metaDO.ID,
		Schema:     entity.Canvas{},
		CreatorID:  params.CreatorID,
	}
	if err := s.DraftRepo.Create(ctx, draftDO); err != nil {
		return nil, err
	}
	return metaDO, nil
}

func (s *serviceImpl) GetWorkflow(ctx context.Context, workflowID int64) (*entity.Meta, *entity.Draft, error) {
	if workflowID <= 0 {
		return nil, nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "workflow id is required"))
	}
	metaDO, err := s.MetaRepo.GetByID(ctx, workflowID)
	if err != nil {
		return nil, nil, err
	}
	draftDO, err := s.DraftRepo.GetByWorkflowID(ctx, metaDO.ID)
	if err != nil {
		return nil, nil, err
	}
	return metaDO, draftDO, nil
}

func (s *serviceImpl) ListWorkflows(ctx context.Context, params ListWorkflowsParams) ([]*entity.Meta, int64, error) {
	if params.SpaceID <= 0 {
		return nil, 0, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "space id is required"))
	}
	offset, limit := pagination.Offset(params.Page, params.Size)
	return s.MetaRepo.List(ctx, params.SpaceID, params.Keyword, offset, limit)
}

func (s *serviceImpl) DeleteWorkflow(ctx context.Context, workflowID int64) error {
	if workflowID <= 0 {
		return errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "workflow id is required"))
	}
	return s.MetaRepo.CascadeDelete(ctx, workflowID)
}

func (s *serviceImpl) SaveDraft(ctx context.Context, params SaveDraftParams) (*entity.Snapshot, error) {
	if params.WorkflowID <= 0 {
		return nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "workflow id is required"))
	}
	canvas, err := parseCanvas(params.SchemaJSON)
	if err != nil {
		return nil, err
	}
	baseCommitID := params.BaseCommitID
	if baseCommitID == 0 {
		// not enabled optimistic lock, take the current commit of the draft as the base
		draftDO, getErr := s.DraftRepo.GetByWorkflowID(ctx, params.WorkflowID)
		if getErr != nil {
			return nil, getErr
		}
		baseCommitID = draftDO.CommitID
	}

	commitID, err := s.IDGen.GenID(ctx)
	if err != nil {
		return nil, err
	}

	snapshotDO := &entity.Snapshot{
		WorkflowID:   params.WorkflowID,
		CommitID:     commitID,
		BaseCommitID: baseCommitID,
		Schema:       canvas,
		Message:      strings.TrimSpace(params.Message),
		Kind:         entity.SnapshotKindSave,
		CreatorID:    params.CreatorID,
	}
	if err := s.DraftRepo.SaveWithSnapshot(ctx, snapshotDO); err != nil {
		return nil, err
	}
	return snapshotDO, nil
}

func (s *serviceImpl) PublishWorkflow(ctx context.Context, params PublishWorkflowParams) (*entity.Version, int64, error) {
	if params.WorkflowID <= 0 {
		return nil, 0, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "workflow id is required"))
	}
	metaDO, err := s.MetaRepo.GetByID(ctx, params.WorkflowID)
	if err != nil {
		return nil, 0, err
	}

	var (
		canvas       entity.Canvas
		commitID     int64
		baseCommitID int64
	)

	if params.CommitID > 0 {
		// specify commit release, it must be snapshot of this workflow
		snapshotDO, snapErr := s.SnapshotRepo.GetByCommitID(ctx, metaDO.ID, params.CommitID)
		if snapErr != nil {
			return nil, 0, snapErr
		}
		if len(snapshotDO.Schema) == 0 {
			return nil, 0, errorx.New(errno.ErrWorkflowEmptyCanvasCode)
		}
		canvas, commitID, baseCommitID = snapshotDO.Schema, snapshotDO.CommitID, snapshotDO.BaseCommitID
	} else {
		draftDO, getErr := s.DraftRepo.GetByWorkflowID(ctx, params.WorkflowID)
		if getErr != nil {
			return nil, 0, getErr
		}
		if len(draftDO.Schema) == 0 {
			return nil, 0, errorx.New(errno.ErrWorkflowEmptyCanvasCode)
		}
		canvas = draftDO.Schema
		newCommitID, genErr := s.IDGen.GenID(ctx)
		if genErr != nil {
			return nil, 0, genErr
		}
		commitID = newCommitID
		baseCommitID = draftDO.CommitID
		if err := s.SnapshotRepo.Create(ctx, &entity.Snapshot{
			WorkflowID:   params.WorkflowID,
			CommitID:     commitID,
			BaseCommitID: baseCommitID,
			Schema:       canvas,
			Message:      "publish",
			Kind:         entity.SnapshotKindPublish,
			CreatorID:    params.CreatorID,
		}); err != nil {
			return nil, 0, err
		}
	}

	description := params.Description
	next, err := nextVersionLabel(metaDO.LatestVersion)
	if err != nil {
		return nil, 0, err
	}

	var lastErr error
	for attempt := 0; attempt < maxPublishRetries; attempt++ {
		versionDO := &entity.Version{
			WorkflowID:  params.WorkflowID,
			Version:     fmt.Sprintf("v%d", next),
			CommitID:    commitID,
			Schema:      canvas,
			Description: description,
			CreatorID:   params.CreatorID,
		}
		if err := s.VersionRepo.CreateAndPublish(ctx, versionDO); err == nil {
			return versionDO, commitID, err
		} else {
			lastErr = err
		}
		// refetch latest version and add 1 when conflict
		latest, getErr := s.VersionRepo.GetLatest(ctx, params.WorkflowID)
		if getErr != nil {
			return nil, 0, getErr
		}
		next, err = bumpVersionLabel(latest.Version)
		if err != nil {
			return nil, 0, err
		}
	}
	return nil, commitID, lastErr
}

func (s *serviceImpl) ListVersions(ctx context.Context, workflowID int64) ([]*entity.Version, error) {
	if workflowID <= 0 {
		return nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "workflow id is required"))
	}
	return s.VersionRepo.ListByWorkflowID(ctx, workflowID)
}

func (s *serviceImpl) ListSnapshots(ctx context.Context, workflowID int64, limit int32) ([]*entity.Snapshot, error) {
	if workflowID <= 0 {
		return nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "workflow id is required"))
	}
	return s.SnapshotRepo.ListByWorkflowID(ctx, workflowID, limit)
}

func (s *serviceImpl) RunWorkflow(ctx context.Context, params RunWorkflowParams) (*RunWorkflowResult, error) {
	if params.WorkflowID <= 0 {
		return nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "workflow id is required"))
	}
	metaDO, err := s.MetaRepo.GetByID(ctx, params.WorkflowID)
	if err != nil {
		return nil, err
	}
	commitID := params.CommitID
	if commitID == 0 {
		draftDO, getErr := s.DraftRepo.GetByWorkflowID(ctx, params.WorkflowID)
		if getErr != nil {
			return nil, getErr
		}
		commitID = draftDO.CommitID
	}
	if commitID == 0 {
		return nil, errorx.New(errno.ErrWorkflowEmptyCanvasCode)
	}
	snapshotDO, err := s.SnapshotRepo.GetByCommitID(ctx, params.WorkflowID, commitID)
	if err != nil {
		return nil, err
	}
	canvas, err := executor.ParseCanvas(marshalCanvas(snapshotDO.Schema))
	if err != nil {
		return nil, err
	}
	runnable, err := s.Executor.Compile(ctx, canvas)
	if err != nil {
		return nil, err
	}

	input, err := parseRunInput(params.InputJSON)
	if err != nil {
		return nil, err
	}
	executionDO := &entity.Execution{
		SpaceID:    metaDO.SpaceID,
		WorkflowID: metaDO.ID,
		CommitID:   commitID,
		Kind:       entity.ExecutionKindTrial,
		Status:     entity.ExecutionStatusRunning,
		Input:      input,
		CreatorID:  params.CreatorID,
		StartedAt:  time.Now().UnixMilli(),
	}
	if err := s.ExecutionRepo.Create(ctx, executionDO); err != nil {
		return nil, err
	}

	recorder := s.NodeExecutionRepo.NewRecorder(ctx, executionDO)

	var runErr error
	var state map[string]any
	func() {
		defer func() {
			if rec := recover(); rec != nil {
				runErr = fmt.Errorf("workflow panic: %v", rec)
			}
		}()
		state, runErr = runnable.Run(ctx, input, recorder)
	}()

	result := &RunWorkflowResult{
		Execution: executionDO,
		NodeTotal: int32(len(canvas.Nodes)),
	}

	if runErr != nil {
		now, _ := s.ExecutionRepo.Finish(ctx, executionDO.ID, entity.ExecutionStatusFailed, nil, runErr.Error())
		executionDO.FinishedAt = now
		executionDO.Status = entity.ExecutionStatusFailed
		executionDO.Error = runErr.Error()
		result.NodeSkipped = s.countSkipped(ctx, executionDO.ID)
		return result, nil
	}

	output := executor.OutputOf(state)
	if output == nil {
		output = map[string]any{}
	}
	outputJSON := entity.JSONObject(output)
	now, err := s.ExecutionRepo.Finish(ctx, executionDO.ID, entity.ExecutionStatusSuccess, &outputJSON, "")
	if err != nil {
		return nil, err
	}
	executionDO.FinishedAt = now
	executionDO.Status = entity.ExecutionStatusSuccess
	executionDO.Output = outputJSON

	result.Output = output
	result.NodeSkipped = s.countSkipped(ctx, executionDO.ID)
	return result, nil
}

func (s *serviceImpl) GetExecution(ctx context.Context, executionID int64) (*entity.Execution, []*entity.NodeExecution, error) {
	if executionID <= 0 {
		return nil, nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "execution id is required"))
	}
	executionDO, err := s.ExecutionRepo.GetByID(ctx, executionID)
	if err != nil {
		return nil, nil, err
	}
	nodes, err := s.NodeExecutionRepo.ListByExecutionID(ctx, executionID)
	if err != nil {
		return nil, nil, err
	}
	return executionDO, nodes, nil
}

func (s *serviceImpl) countSkipped(ctx context.Context, executionID int64) int32 {
	nodes, err := s.NodeExecutionRepo.ListByExecutionID(ctx, executionID)
	if err != nil {
		return 0
	}
	var skipped int32
	for _, node := range nodes {
		if node.Status == entity.NodeExecSkipped {
			skipped++
		}
	}
	return skipped
}

func marshalCanvas(canvas entity.Canvas) string {
	if len(canvas) == 0 {
		return ""
	}
	raw, err := json.Marshal(canvas)
	if err != nil {
		return ""
	}
	return string(raw)
}

func parseRunInput(raw string) (map[string]any, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "null" {
		return map[string]any{}, nil
	}
	var input map[string]any
	if err := json.Unmarshal([]byte(trimmed), &input); err != nil {
		return nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "input json: "+err.Error()))
	}
	return input, nil
}

func nextVersionLabel(latest string) (int, error) {
	if strings.TrimSpace(latest) == "" {
		return 1, nil
	}
	return bumpVersionLabel(latest)
}

func bumpVersionLabel(label string) (int, error) {
	n, err := strconv.Atoi(strings.TrimPrefix(strings.TrimSpace(label), "v"))
	if err != nil || n < 0 {
		return 0, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "corrupt version label: "+label))
	}
	return n + 1, nil
}

func parseCanvas(schemaJSON string) (entity.Canvas, error) {
	schemaJSON = strings.TrimSpace(schemaJSON)
	if schemaJSON == "" {
		return entity.Canvas{}, nil
	}
	if len(schemaJSON) > maxCanvasBytes {
		return nil, errorx.New(errno.ErrWorkflowInvalidCanvasCode, errorx.KV("msg", "canvas json too large"))
	}
	var canvas entity.Canvas
	if err := json.Unmarshal([]byte(schemaJSON), &canvas); err != nil {
		return nil, errorx.New(errno.ErrWorkflowInvalidCanvasCode, errorx.KV("msg", err.Error()))
	}
	return canvas, nil
}
