package workflow

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/api/model/workflow"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	workflowService "github.com/KurobaKaitou/minicoze/backend/domain/workflow/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/cloudwego/hertz/pkg/common/json"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC workflowService.WorkflowService
	UserSVC   userService.UserService
}

func (s *ApplicationService) CreateWorkflow(ctx context.Context, req *workflow.CreateWorkflowRequest) (resp *workflow.CreateWorkflowResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	metaDO, err := s.DomainSVC.CreateWorkflow(ctx, workflowService.CreateWorkflowParams{
		SpaceID:     req.GetSpaceID(),
		CreatorID:   uid,
		Name:        req.GetName(),
		Description: req.GetDescription(),
		IconURI:     req.GetIconURI(),
	})
	if err != nil {
		return nil, err
	}
	return &workflow.CreateWorkflowResponse{
		Code: 0,
		Data: metaDo2To(metaDO),
	}, err
}

func (s *ApplicationService) GetWorkflow(ctx context.Context, req *workflow.GetWorkflowRequest) (resp *workflow.GetWorkflowResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	metaDO, draftDO, err := s.DomainSVC.GetWorkflow(ctx, req.GetWorkflowID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, metaDO.SpaceID, uid); err != nil {
		return nil, err
	}
	return &workflow.GetWorkflowResponse{
		Code: 0,
		Data: &workflow.WorkflowDetail{
			Meta:  metaDo2To(metaDO),
			Draft: draftDo2To(draftDO),
		},
	}, nil
}

func (s *ApplicationService) ListWorkflows(ctx context.Context, req *workflow.ListWorkflowsRequest) (resp *workflow.ListWorkflowsResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.UserSVC.CheckSpaceMembership(ctx, req.GetSpaceID(), uid); err != nil {
		return nil, err
	}
	metaDOs, total, err := s.DomainSVC.ListWorkflows(ctx, workflowService.ListWorkflowsParams{
		SpaceID: req.GetSpaceID(),
		Keyword: req.GetKeyword(),
		Page:    int(req.GetPage()),
		Size:    int(req.GetSize()),
	})
	if err != nil {
		return nil, err
	}
	return &workflow.ListWorkflowsResponse{
		Code: 0,
		Data: &workflow.WorkflowListData{
			Items: slices.Transform(metaDOs, metaDo2To),
			Total: total,
		},
	}, nil
}

func (s *ApplicationService) DeleteWorkflow(ctx context.Context, req *workflow.DeleteWorkflowRequest) (resp *workflow.DeleteWorkflowResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkWorkflowAccess(ctx, req.GetWorkflowID(), uid); err != nil {
		return nil, err
	}
	if err := s.DomainSVC.DeleteWorkflow(ctx, req.GetWorkflowID()); err != nil {
		return nil, err
	}
	return &workflow.DeleteWorkflowResponse{
		Code: 0,
	}, nil
}

func (s *ApplicationService) SaveDraft(ctx context.Context, req *workflow.SaveDraftRequest) (resp *workflow.SaveDraftResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkWorkflowAccess(ctx, req.GetWorkflowID(), uid); err != nil {
		return nil, err
	}
	draftDO, err := s.DomainSVC.SaveDraft(ctx, workflowService.SaveDraftParams{
		WorkflowID:   req.GetWorkflowID(),
		CreatorID:    uid,
		SchemaJSON:   req.GetSchemaJSON(),
		Message:      req.GetMessage(),
		BaseCommitID: req.GetBaseCommitID(),
	})
	if err != nil {
		return nil, err
	}
	return &workflow.SaveDraftResponse{
		Code: 0,
		Data: &workflow.SaveDraftData{
			CommitID: draftDO.CommitID,
		},
	}, nil
}

func (s *ApplicationService) checkWorkflowAccess(ctx context.Context, workflowID int64, userID int64) error {
	metaDO, _, err := s.DomainSVC.GetWorkflow(ctx, workflowID)
	if err != nil {
		return err
	}
	return s.UserSVC.CheckSpaceMembership(ctx, metaDO.SpaceID, userID)
}

func (s *ApplicationService) PublishWorkflow(ctx context.Context, req *workflow.PublishWorkflowRequest) (resp *workflow.PublishWorkflowResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkWorkflowAccess(ctx, req.GetWorkflowID(), uid); err != nil {
		return nil, err
	}
	versionDO, commitID, err := s.DomainSVC.PublishWorkflow(ctx, workflowService.PublishWorkflowParams{
		WorkflowID:  req.GetWorkflowID(),
		CreatorID:   uid,
		CommitID:    req.GetCommitID(),
		Description: req.GetDescription(),
	})
	if err != nil {
		return nil, err
	}
	return &workflow.PublishWorkflowResponse{
		Code: 0,
		Data: &workflow.PublishWorkflowData{
			Version:  versionDo2To(versionDO),
			CommitID: commitID,
		},
	}, nil
}

func (s *ApplicationService) ListVersions(ctx context.Context, req *workflow.ListVersionsRequest) (resp *workflow.ListVersionsResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkWorkflowAccess(ctx, req.GetWorkflowID(), uid); err != nil {
		return nil, err
	}
	versionDOs, err := s.DomainSVC.ListVersions(ctx, req.GetWorkflowID())
	if err != nil {
		return nil, err
	}
	return &workflow.ListVersionsResponse{
		Code: 0,
		Data: slices.Transform(versionDOs, versionDo2To),
	}, nil
}

func (s *ApplicationService) ListSnapshots(ctx context.Context, req *workflow.ListSnapshotsRequest) (resp *workflow.ListSnapshotsResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkWorkflowAccess(ctx, req.GetWorkflowID(), uid); err != nil {
		return nil, err
	}
	snapshotDOs, err := s.DomainSVC.ListSnapshots(ctx, req.GetWorkflowID(), req.GetLimit())
	if err != nil {
		return nil, err
	}
	return &workflow.ListSnapshotsResponse{
		Code: 0,
		Data: slices.Transform(snapshotDOs, snapshotDo2To),
	}, nil
}

func (s *ApplicationService) RunWorkflow(ctx context.Context, req *workflow.RunWorkflowRequest) (resp *workflow.RunWorkflowResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	if err := s.checkWorkflowAccess(ctx, req.GetWorkflowID(), uid); err != nil {
		return nil, err
	}
	result, err := s.DomainSVC.RunWorkflow(ctx, workflowService.RunWorkflowParams{
		WorkflowID: req.GetWorkflowID(),
		CreatorID:  uid,
		CommitID:   req.GetCommitID(),
		InputJSON:  req.GetInputJSON(),
	})
	if err != nil {
		return nil, err
	}
	return &workflow.RunWorkflowResponse{
		Code: 0,
		Data: &workflow.RunWorkflowData{
			Execution:   executionDo2To(result.Execution),
			OutputJSON:  jsonString(result.Output),
			NodeTotal:   result.NodeTotal,
			NodeSkipped: result.NodeSkipped,
		},
	}, nil
}

func (s *ApplicationService) GetExecution(ctx context.Context, req *workflow.GetExecutionRequest) (resp *workflow.GetExecutionResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	executionDO, nodes, err := s.DomainSVC.GetExecution(ctx, req.GetExecutionID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, executionDO.SpaceID, uid); err != nil {
		return nil, err
	}
	return &workflow.GetExecutionResponse{
		Code: 0,
		Data: &workflow.ExecutionDetail{
			Execution: executionDo2To(executionDO),
			Nodes:     slices.Transform(nodes, nodeExecutionDo2To),
		},
	}, nil
}

func (s *ApplicationService) ListExecutionSpans(ctx context.Context, req *workflow.ListExecutionSpansRequest) (resp *workflow.ListExecutionSpansResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	spaceID, spanViews, err := s.DomainSVC.ListExecutionSpans(ctx, req.GetExecutionID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, spaceID, uid); err != nil {
		return nil, err
	}
	return &workflow.ListExecutionSpansResponse{
		Code: 0,
		Data: &workflow.ExecutionSpanData{
			ExecutionID: req.GetExecutionID(),
			Spans:       slices.Transform(spanViews, spanViewDo2To),
		},
	}, nil
}

func (s *ApplicationService) CancelExecution(ctx context.Context, req *workflow.CancelExecutionRequest) (resp *workflow.CancelExecutionResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	executionDO, _, err := s.DomainSVC.GetExecution(ctx, req.GetExecutionID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, executionDO.SpaceID, uid); err != nil {
		return nil, err
	}
	if err := s.DomainSVC.CancelExecution(ctx, req.GetExecutionID()); err != nil {
		return nil, err
	}
	return &workflow.CancelExecutionResponse{Code: 0}, nil
}

func (s *ApplicationService) StreamExecution(ctx context.Context, req *workflow.StreamExecutionRequest, emit func(event string, data any) error) error {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	executionDO, _, err := s.DomainSVC.GetExecution(ctx, req.GetExecutionID())
	if err != nil {
		return err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, executionDO.SpaceID, uid); err != nil {
		return err
	}
	return s.DomainSVC.StreamExecution(ctx, req.GetExecutionID(), emit)
}

func jsonString(value any) string {
	if value == nil {
		return "{}"
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return "{}"
	}
	return string(raw)
}

func spanViewDo2To(spanViewDO *entity.SpanView) *workflow.NodeSpan {
	return &workflow.NodeSpan{
		ID:               spanViewDO.ID,
		NodeID:           spanViewDO.NodeID,
		ParentSpanID:     spanViewDO.ParentSpanID,
		SpanType:         string(spanViewDO.SpanType),
		Name:             spanViewDO.NodeID,
		Status:           string(spanViewDO.Status),
		StartAt:          spanViewDO.StartAt,
		EndAt:            spanViewDO.EndAt,
		DurationMs:       spanViewDO.DurationMs,
		PromptTokens:     spanViewDO.PromptTokens,
		CompletionTokens: spanViewDO.CompletionTokens,
		Meta:             spanViewDO.Meta,
	}

}

func metaDo2To(metaDO *entity.Meta) *workflow.WorkflowMeta {
	metaTO := &workflow.WorkflowMeta{
		ID:            metaDO.ID,
		SpaceID:       metaDO.SpaceID,
		CreatorID:     metaDO.CreatorID,
		Name:          metaDO.Name,
		IconURI:       metaDO.IconURI,
		Description:   &metaDO.Description,
		LatestVersion: metaDO.LatestVersion,
		CreatedAt:     metaDO.CreatedAt,
		UpdatedAt:     metaDO.UpdatedAt,
	}
	return metaTO
}

func draftDo2To(draftDO *entity.Draft) *workflow.WorkflowDraft {
	schemaJSON, _ := json.Marshal(draftDO.Schema)
	return &workflow.WorkflowDraft{
		WorkflowID: draftDO.WorkflowID,
		CommitID:   draftDO.CommitID,
		SchemaJSON: string(schemaJSON),
		CreatedAt:  draftDO.CreatedAt,
		UpdatedAt:  draftDO.UpdatedAt,
	}
}

func versionDo2To(versionDO *entity.Version) *workflow.WorkflowVersion {
	schemaJSON, _ := json.Marshal(versionDO.Schema)
	return &workflow.WorkflowVersion{
		ID:          versionDO.ID,
		WorkflowID:  versionDO.WorkflowID,
		Version:     versionDO.Version,
		CommitID:    versionDO.CommitID,
		Description: &versionDO.Description,
		CreatorID:   versionDO.CreatorID,
		CreatedAt:   versionDO.CreatedAt,
		SchemaJSON:  string(schemaJSON),
	}
}

func snapshotDo2To(snapshotDO *entity.Snapshot) *workflow.WorkflowSnapshot {
	schemaJSON, _ := json.Marshal(snapshotDO.Schema)
	return &workflow.WorkflowSnapshot{
		ID:           snapshotDO.ID,
		WorkflowID:   snapshotDO.WorkflowID,
		CommitID:     snapshotDO.CommitID,
		BaseCommitID: snapshotDO.BaseCommitID,
		SchemaJSON:   string(schemaJSON),
		Message:      snapshotDO.Message,
		Kind:         int32(snapshotDO.Kind),
		CreatorID:    snapshotDO.CreatorID,
		CreatedAt:    snapshotDO.CreatedAt,
	}
}

func executionDo2To(executionDO *entity.Execution) *workflow.WorkflowExecution {
	return &workflow.WorkflowExecution{
		ID:         executionDO.ID,
		WorkflowID: executionDO.WorkflowID,
		CommitID:   executionDO.CommitID,
		Kind:       int32(executionDO.Kind),
		Status:     int32(executionDO.Status),
		InputJSON:  jsonString(executionDO.Input),
		OutputJSON: jsonString(executionDO.Output),
		Error:      optionalString(executionDO.Error),
		CreatorID:  executionDO.CreatorID,
		StartedAt:  executionDO.StartedAt,
		FinishedAt: executionDO.FinishedAt,
	}
}

func nodeExecutionDo2To(nodeExecutionDO *entity.NodeExecution) *workflow.NodeExecution {
	return &workflow.NodeExecution{
		ID:               nodeExecutionDO.ID,
		ExecutionID:      nodeExecutionDO.ExecutionID,
		NodeID:           nodeExecutionDO.NodeID,
		NodeType:         nodeExecutionDO.NodeType,
		Seq:              nodeExecutionDO.Seq,
		Status:           int32(nodeExecutionDO.Status),
		InputJSON:        jsonString(nodeExecutionDO.Input),
		OutputJSON:       jsonString(nodeExecutionDO.Output),
		Error:            optionalString(nodeExecutionDO.Error),
		PromptTokens:     nodeExecutionDO.PromptTokens,
		CompletionTokens: nodeExecutionDO.CompletionTokens,
		Cost:             nodeExecutionDO.Cost,
		StartedAt:        nodeExecutionDO.StartedAt,
		FinishedAt:       nodeExecutionDO.FinishedAt,
	}
}

func optionalString(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
