package service

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/repository"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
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
	SpanReader        repository.NodeSpanReader
	EventSink         executor.EventSink
	EventSource       executor.EventSource
	Executor          executor.Executor
	SpanTracer        executor.SpanTracer
	IDGen             idgen.IDGenerator
}

func NewWorkflowDomain(ctx context.Context, c *Components) WorkflowService {
	return &serviceImpl{
		Components: c,
	}
}

type serviceImpl struct {
	*Components

	// running map
	runs sync.Map
}

const maxPublishRetries = 2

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
	canvas, err := validateCanvasJSON(params.SchemaJSON)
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

	canvasJSON, marshalErr := json.Marshal(canvas)
	if marshalErr != nil {
		return nil, 0, errorx.New(errno.ErrWorkflowInvalidCanvasCode, errorx.KV("msg", "canvas json: "+marshalErr.Error()))
	}
	graph, parseErr := executor.ParseCanvas(string(canvasJSON))
	if parseErr != nil {
		return nil, 0, parseErr
	}
	if _, compileErr := s.Executor.Compile(ctx, graph); compileErr != nil {
		return nil, 0, compileErr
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

func (s *serviceImpl) GetPublishedVersion(ctx context.Context, workflowID int64) (*entity.Meta, *entity.Version, error) {
	if workflowID <= 0 {
		return nil, nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "workflow id is required"))
	}
	metaDO, err := s.MetaRepo.GetByID(ctx, workflowID)
	if err != nil {
		return nil, nil, err
	}
	if strings.TrimSpace(metaDO.LatestVersion) == "" {
		return metaDO, nil, nil
	}
	versionDO, err := s.VersionRepo.GetLatest(ctx, workflowID)
	if err != nil {
		return nil, nil, err
	}
	return metaDO, versionDO, nil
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
	input, err := parseRunInput(params.InputJSON)
	if err != nil {
		return nil, err
	}
	executionDO, runnable, nodeConfigs, nodeTotal, err := s.prepareExecution(ctx, params.WorkflowID, params.CommitID, params.CreatorID, entity.ExecutionKindTrial, input)
	if err != nil {
		return nil, err
	}

	asyncCtx, cancel := context.WithCancel(context.WithoutCancel(ctx))
	s.runs.Store(executionDO.ID, cancel)
	go s.asyncExecute(asyncCtx, runnable, executionDO, input, nodeConfigs)

	return &RunWorkflowResult{
		Execution: executionDO,
		NodeTotal: nodeTotal,
	}, nil
}

func (s *serviceImpl) RunWorkflowSync(ctx context.Context, params RunWorkflowSyncParams) (*RunWorkflowResult, error) {
	if params.WorkflowID <= 0 {
		return nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "workflow id is required"))
	}
	input := params.Input
	if input == nil {
		input = map[string]any{}
	}
	kind := params.Kind
	if kind == 0 {
		kind = entity.ExecutionKindFormal
	}
	executionDO, runnable, nodeConfigs, nodeTotal, err := s.prepareExecution(ctx, params.WorkflowID, params.CommitID, params.CreatorID, kind, input)
	if err != nil {
		return nil, err
	}
	runCtx, cancel := context.WithCancel(ctx)
	s.runs.Store(executionDO.ID, cancel)
	output, runErr := s.executeOnce(runCtx, runnable, executionDO, input, nodeConfigs)
	s.runs.Delete(executionDO.ID)

	result := &RunWorkflowResult{
		Execution: executionDO,
		Output:    output,
		NodeTotal: nodeTotal,
	}
	result.NodeSkipped = s.countSkipped(ctx, executionDO.ID)
	if runErr != nil {
		return result, runErr
	}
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

func (s *serviceImpl) MarkInterruptedExecutions(ctx context.Context) (int64, error) {
	return s.ExecutionRepo.MarkInterrupted(ctx)
}

func (s *serviceImpl) ListExecutionSpans(ctx context.Context, executionID int64) (int64, []*entity.SpanView, error) {
	if executionID <= 0 {
		return 0, nil, errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "execution id is required"))
	}
	executionDO, err := s.ExecutionRepo.GetByID(ctx, executionID)
	if err != nil {
		return 0, nil, err
	}
	if s.SpanReader == nil {
		return executionDO.SpaceID, nil, nil
	}
	spans, err := s.SpanReader.ListByExecution(ctx, executionDO.ID)
	if err != nil {
		return 0, nil, err
	}
	return executionDO.SpaceID, spans, nil
}

func (s *serviceImpl) CancelExecution(ctx context.Context, executionID int64) error {
	if executionID <= 0 {
		return errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "execution id is required"))
	}
	executionDO, err := s.ExecutionRepo.GetByID(ctx, executionID)
	if err != nil {
		return err
	}
	if executionDO.Status != entity.ExecutionStatusRunning {
		return errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "execution is not running"))
	}
	if _, err := s.ExecutionRepo.Finish(ctx, executionDO.ID, entity.ExecutionStatusCancelled, nil, "cancelled by user"); err != nil {
		return err
	}
	if value, loaded := s.runs.LoadAndDelete(executionDO.ID); loaded {
		value.(context.CancelFunc)()
	}
	return nil
}

func (s *serviceImpl) StreamExecution(ctx context.Context, executionID int64, emit func(event string, data any) error) error {
	if executionID <= 0 {
		return errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "execution id is required"))
	}
	known := make(map[int32]entity.NodeExec, 16)
	const pollInterval = 200 * time.Millisecond
	ticker := time.NewTicker(pollInterval)
	defer ticker.Stop()

	var events <-chan executor.ExecutionEvent
	if s.EventSource != nil {
		ch, unsubscribe := s.EventSource.Subscribe(executionID)
		events = ch
		defer unsubscribe()
	}

	drainDeltas := func() error {
		for {
			select {
			case evt, ok := <-events:
				if !ok {
					events = nil
					return nil
				}
				if err := emit("workflow.node.delta", evt); err != nil {
					return err
				}
			default:
				return nil
			}
		}
	}

	lastPoll := time.Time{}
	for {
		if time.Since(lastPoll) >= pollInterval {
			lastPoll = time.Now()
			executionDO, nodes, err := s.GetExecution(ctx, executionID)
			if err != nil {
				return err
			}
			for _, node := range nodes {
				prev, seen := known[node.Seq]
				if node.Status == entity.NodeExecRunning {
					if !seen {
						if err := emit("workflow.node", executor.ExecutionEvent{
							NodeID:   node.NodeID,
							NodeType: node.NodeType,
							Seq:      node.Seq,
							Status:   int32(node.Status),
						}); err != nil {
							return err
						}
						known[node.Seq] = node.Status
					}
					continue
				}
				if seen && prev == node.Status {
					continue
				}
				if err := emit("workflow.node", executor.ExecutionEvent{
					NodeID:   node.NodeID,
					NodeType: node.NodeType,
					Seq:      node.Seq,
					Status:   int32(node.Status),
					Error:    node.Error,
				}); err != nil {
					return err
				}
				known[node.Seq] = node.Status
			}
			if executionDO.Status != entity.ExecutionStatusRunning {
				_ = drainDeltas()
				_ = emit("workflow.execution.end", executor.ExecutionEvent{
					Status: int32(executionDO.Status),
					Error:  executionDO.Error,
				})
				return nil
			}
		}
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		case evt, ok := <-events:
			if !ok {
				events = nil
				continue
			}
			if err := emit("workflow.node.delta", evt); err != nil {
				return err
			}
			if err := drainDeltas(); err != nil {
				return err
			}
		}
	}
}

func (s *serviceImpl) SyncAgentWorkflowRefs(ctx context.Context, agentID int64, workflowIDs []int64) error {
	if agentID <= 0 {
		return errorx.New(errno.ErrWorkflowInvalidParamsCode, errorx.KV("msg", "agent id is required"))
	}
	now := time.Now().UnixMilli()
	refs := make([]*entity.Reference, 0, len(workflowIDs))
	seen := make(map[int64]bool, len(workflowIDs))
	for _, workflowID := range workflowIDs {
		if workflowID <= 0 || seen[workflowID] {
			continue
		}
		seen[workflowID] = true
		refs = append(refs, &entity.Reference{
			WorkflowID:      0,
			ReferAgentID:    agentID,
			ReferWorkflowID: workflowID,
			ReferType:       entity.ReferenceTypeAgentTool,
			CreatedAt:       now,
		})
	}
	return s.ReferenceRepo.ReplaceAgentRefs(ctx, agentID, refs)
}

func (s *serviceImpl) ClearAgentWorkflowRefs(ctx context.Context, agentID int64) error {
	if agentID <= 0 {
		return nil
	}
	return s.ReferenceRepo.ClearAgentRefs(ctx, agentID)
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

func (s *serviceImpl) prepareExecution(ctx context.Context, workflowID, commitID, creatorID int64, kind entity.ExecutionKind, input map[string]any) (*entity.Execution, executor.Runnable, map[string]map[string]any, int32, error) {
	metaDO, err := s.MetaRepo.GetByID(ctx, workflowID)
	if err != nil {
		return nil, nil, nil, 0, err
	}
	if commitID == 0 {
		draftDO, getErr := s.DraftRepo.GetByWorkflowID(ctx, workflowID)
		if getErr != nil {
			return nil, nil, nil, 0, getErr
		}
		commitID = draftDO.CommitID
	}
	if commitID == 0 {
		return nil, nil, nil, 0, errorx.New(errno.ErrWorkflowEmptyCanvasCode)
	}
	snapshotDO, err := s.SnapshotRepo.GetByCommitID(ctx, workflowID, commitID)
	if err != nil {
		return nil, nil, nil, 0, err
	}
	canvas, err := executor.ParseCanvas(marshalCanvas(snapshotDO.Schema))
	if err != nil {
		return nil, nil, nil, 0, err
	}
	runnable, err := s.Executor.Compile(ctx, canvas)
	if err != nil {
		return nil, nil, nil, 0, err
	}
	executionDO := &entity.Execution{
		SpaceID:    metaDO.SpaceID,
		WorkflowID: metaDO.ID,
		CommitID:   commitID,
		Kind:       kind,
		Status:     entity.ExecutionStatusRunning,
		Input:      input,
		CreatorID:  creatorID,
		StartedAt:  time.Now().UnixMilli(),
	}
	if err := s.ExecutionRepo.Create(ctx, executionDO); err != nil {
		return nil, nil, nil, 0, err
	}

	nodeConfigs := make(map[string]map[string]any, len(canvas.Nodes))
	for _, node := range canvas.Nodes {
		if node != nil {
			nodeConfigs[node.ID] = node.Config
		}
	}
	return executionDO, runnable, nodeConfigs, int32(len(canvas.Nodes)), nil
}

func (s *serviceImpl) executeOnce(ctx context.Context, runnable executor.Runnable, executionDO *entity.Execution, input map[string]any, nodeConfig map[string]map[string]any) (output map[string]any, runErr error) {
	writeCtx := context.WithoutCancel(ctx)
	finish := func(status entity.ExecutionStatus, result *entity.JSONObject, msg string) entity.ExecutionStatus {
		if current, err := s.ExecutionRepo.GetByID(writeCtx, executionDO.ID); err == nil &&
			current.Status != entity.ExecutionStatusRunning {
			return current.Status
		}
		if _, err := s.ExecutionRepo.Finish(writeCtx, executionDO.ID, status, result, msg); err != nil {
			logs.CtxErrorf(writeCtx, "[workflow] finish execution %d failed: %v", executionDO.ID, err)
		}
		return status
	}
	defer func() {
		if rec := recover(); rec != nil {
			msg := fmt.Sprintf("workflow panic: %v", rec)
			logs.CtxErrorf(writeCtx, "[workflow] execution %d panicked: %s", executionDO.ID, msg)
			finish(entity.ExecutionStatusFailed, nil, msg)
			runErr = fmt.Errorf("%s", msg)
		}
	}()

	recorder := s.NodeExecutionRepo.NewRecorder(writeCtx, executionDO, s.SpanTracer, nodeConfig, s.EventSink)
	state, err := runnable.Run(ctx, input, recorder)
	if err != nil {
		finalStatus := finish(entity.ExecutionStatusFailed, nil, err.Error())
		executionDO.Status = finalStatus
		if finalStatus == entity.ExecutionStatusFailed {
			executionDO.Error = err.Error()
		}
		return nil, err
	}
	result := executor.OutputOf(state)
	if result == nil {
		result = map[string]any{}
	}

	outputJSON := entity.JSONObject(result)
	finalStatus := finish(entity.ExecutionStatusSuccess, &outputJSON, "")
	executionDO.Status = finalStatus
	if finalStatus != entity.ExecutionStatusSuccess {
		return nil, fmt.Errorf("workflow execution %d finished as status %d", executionDO.ID, finalStatus)
	}
	executionDO.Output = outputJSON
	return result, nil
}

func (s *serviceImpl) asyncExecute(ctx context.Context, runnable executor.Runnable, executionDO *entity.Execution, input map[string]any, nodeConfigs map[string]map[string]any) {
	defer s.runs.Delete(executionDO.ID)
	if _, err := s.executeOnce(ctx, runnable, executionDO, input, nodeConfigs); err != nil {
		logs.CtxErrorf(ctx, "[workflow] async execute execution %d failed: %v", executionDO.ID, err)
	}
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

func validateCanvasJSON(schemaJSON string) (entity.Canvas, error) {
	schemaJSON = strings.TrimSpace(schemaJSON)
	if schemaJSON == "" {
		return entity.Canvas{}, nil
	}
	if len(schemaJSON) > executor.MaxCanvasBytes {
		return nil, errorx.New(errno.ErrWorkflowInvalidCanvasCode, errorx.KV("msg", "canvas json too large"))
	}
	var canvas entity.Canvas
	if err := json.Unmarshal([]byte(schemaJSON), &canvas); err != nil {
		return nil, errorx.New(errno.ErrWorkflowInvalidCanvasCode, errorx.KV("msg", err.Error()))
	}
	return canvas, nil
}
