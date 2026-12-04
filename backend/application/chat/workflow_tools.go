package chat

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	workflowEntity "github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/workflow/executor"
	workflowService "github.com/KurobaKaitou/minicoze/backend/domain/workflow/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/toolcall"
	"github.com/KurobaKaitou/minicoze/backend/pkg/conv"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/cloudwego/eino/schema"
	"github.com/cloudwego/hertz/pkg/protocol/consts"
)

const workflowToolPrefix = "workflow"

func workflowCallName(workflowID int64) string {
	return workflowToolPrefix + strconv.FormatInt(workflowID, 10)
}

func (s *ApplicationService) loadWorkflowBindings(ctx context.Context, userID int64, agentWorkflowJSON string) []*toolcall.Binding {
	if s.WorkflowSVC == nil {
		return nil
	}
	workflowIDs := parseWorkflowIDs(agentWorkflowJSON)
	if len(workflowIDs) == 0 {
		return nil
	}
	bindings := make([]*toolcall.Binding, 0, len(workflowIDs))
	for _, workflowID := range workflowIDs {
		metaDO, versionDO, err := s.WorkflowSVC.GetPublishedVersion(ctx, workflowID)
		if err != nil {
			logs.CtxWarnf(ctx, "[chat] load workflow %d failed: %v", workflowID, err)
			continue
		}
		if versionDO == nil {
			logs.CtxWarnf(ctx, "[chat] workflow %d has no published version, skipped", workflowID)
			continue
		}
		schemaJSON, marshalErr := json.Marshal(versionDO.Schema)
		if marshalErr != nil {
			logs.CtxWarnf(ctx, "[chat] marshal workflow %d schema failed: %v", workflowID, marshalErr)
			continue
		}
		graph, parseErr := executor.ParseCanvas(string(schemaJSON))
		if parseErr != nil {
			logs.CtxWarnf(ctx, "[chat] workflow %d canvas invalid: %v", workflowID, parseErr)
			continue
		}
		params := workflowToolParams(graph)
		description := fmt.Sprintf("%s（工作流 v%s）：把一段已编排的流程当工具调用，入参是它开始节点声明的参数。", metaDO.Name, versionDO.Version)
		commitID := versionDO.CommitID
		workflowName := metaDO.Name
		binding := toolcall.NewWorkflowBinding(workflowCallName(workflowID), workflowName, description, params, func(runCtx context.Context, argumentsJSON string) *toolcall.InvokeResult {
			return s.runWorkflowTool(runCtx, userID, workflowID, commitID, argumentsJSON)
		})
		bindings = append(bindings, binding)
	}
	if len(bindings) > 0 {
		logs.CtxInfof(ctx, "[chat] load %d workflow tool(s)", len(bindings))
	}
	return bindings
}

func (s *ApplicationService) runWorkflowTool(
	ctx context.Context, userID, workflowID, commitID int64, argsJSON string,
) *toolcall.InvokeResult {
	started := time.Now()
	input, err := parseWorkflowArguments(argsJSON)
	if err != nil {
		return &toolcall.InvokeResult{
			Text:   "工作流入参不是合法 JSON 对象：" + err.Error(),
			ErrMsg: err.Error(),
			CostMS: time.Since(started).Milliseconds(),
		}
	}
	result, runErr := s.WorkflowSVC.RunWorkflowSync(ctx, workflowService.RunWorkflowSyncParams{
		WorkflowID: workflowID,
		CommitID:   commitID, // 已发布版本的快照：不可变
		CreatorID:  userID,
		Kind:       workflowEntity.ExecutionKindFormal,
		Input:      input,
	})
	costMS := time.Since(started).Milliseconds()
	refID := ""
	if result != nil && result.Execution != nil {
		refID = strconv.FormatInt(result.Execution.ID, 10)
	}
	if runErr != nil {
		return &toolcall.InvokeResult{
			Text:   "工作流执行失败：" + runErr.Error(),
			ErrMsg: runErr.Error(),
			CostMS: costMS,
			RefID:  refID,
		}
	}
	var body []byte
	if result != nil {
		outputJSON, marshalErr := json.Marshal(result.Output)
		if marshalErr != nil {
			return &toolcall.InvokeResult{
				Text:   "工作流输出无法序列化：" + marshalErr.Error(),
				ErrMsg: marshalErr.Error(),
				CostMS: costMS,
				RefID:  refID,
			}
		}
		body = outputJSON
	}
	return &toolcall.InvokeResult{
		Text:   string(body),
		Status: consts.StatusOK,
		CostMS: costMS,
		RefID:  refID,
	}
}

func workflowToolParams(graph *executor.Graph) map[string]*schema.ParameterInfo {
	specs := executor.StartInputSpecs(graph)
	if len(specs) == 0 {
		return nil
	}
	params := make(map[string]*schema.ParameterInfo, len(specs))
	for _, spec := range specs {
		params[spec.Name] = &schema.ParameterInfo{
			Type:     workflowParamType(spec.Type),
			Desc:     spec.Name,
			Required: spec.Required,
		}
	}
	return params
}

func workflowParamType(kind string) schema.DataType {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case "number":
		return schema.Number
	case "integer":
		return schema.Integer
	case "boolean":
		return schema.Boolean
	default:
		return schema.String
	}
}

func parseWorkflowIDs(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" || raw == "null" || raw == "{}" || raw == "[]" {
		return nil
	}
	var wrapper struct {
		WorkflowIDs []any `json:"workflow_ids"`
	}
	if err := json.Unmarshal([]byte(raw), &wrapper); err == nil && len(wrapper.WorkflowIDs) > 0 {
		return workflowIDsOf(wrapper.WorkflowIDs)
	}
	var list []any
	if err := json.Unmarshal([]byte(raw), &list); err == nil {
		return workflowIDsOf(list)
	}
	return nil
}

func workflowIDsOf(items []any) []int64 {
	out := make([]int64, 0, len(items))
	seen := make(map[int64]bool, len(items))
	for _, item := range items {
		id, ok := conv.ToInt64(item)
		if !ok || id <= 0 || seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	return out
}

func parseWorkflowArguments(argsJSON string) (map[string]any, error) {
	trimmed := strings.TrimSpace(argsJSON)
	if trimmed == "" || trimmed == "null" {
		return map[string]any{}, nil
	}
	var input map[string]any
	if err := json.Unmarshal([]byte(trimmed), &input); err != nil {
		return nil, err
	}
	if input == nil {
		return map[string]any{}, nil
	}
	return input, nil
}
