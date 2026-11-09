import { get, post } from './http';
import type {
  Workflow,
  WorkflowGraphJSON,
  WorkflowPublishRecord,
} from './types';

export const workflowApi = {
  // space_id 是雪花 ID（i64 的字符串形态），全链路按 string 传递，严禁 Number() 转换
  list: (spaceId: string) =>
    get<Workflow[]>(`/workflow/list?space_id=${spaceId}`),
  detail: (workflowId: number) =>
    get<Workflow>(`/workflow/detail?workflow_id=${workflowId}`),
  create: (payload: { space_id: string; name: string; description: string }) =>
    post<Workflow>('/workflow/create', payload),
  update: (payload: {
    workflow_id: number;
    name?: string;
    description?: string;
    graph?: WorkflowGraphJSON;
  }) => post<Workflow>('/workflow/update', payload),
  publish: (workflowId: number) =>
    post<Workflow>('/workflow/publish', { workflow_id: workflowId }),
  remove: (workflowId: number) =>
    post<null>('/workflow/delete', { workflow_id: workflowId }),
  publishHistory: (workflowId: number) =>
    get<WorkflowPublishRecord[]>(
      `/workflow/publish-history?workflow_id=${workflowId}`,
    ),
};

/** 发布前画布校验：返回错误清单（空数组 = 通过） */
export interface GraphIssue {
  nodeId: string;
  nodeTitle: string;
  message: string;
}

export function validateGraph(graph: WorkflowGraphJSON): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const titleOf = (id: string) => {
    const n = graph.nodes.find((x) => x.id === id);
    return String(n?.data?.title ?? n?.type ?? id);
  };
  for (const node of graph.nodes) {
    if (node.type === 'start' || node.type === 'end') {
      // 开始/结束不要求连线
    } else {
      const connected = graph.edges.some(
        (e) => e.sourceNodeID === node.id || e.targetNodeID === node.id,
      );
      if (!connected) {
        issues.push({
          nodeId: node.id,
          nodeTitle: titleOf(node.id),
          message: '节点未与任何节点连线',
        });
      }
    }
    if (node.type === 'llm' && !String(node.data?.model_id ?? '').trim()) {
      issues.push({
        nodeId: node.id,
        nodeTitle: titleOf(node.id),
        message: '大模型节点未选择模型',
      });
    }
    if (
      node.type === 'condition' &&
      !String(node.data?.expression ?? '').trim()
    ) {
      issues.push({
        nodeId: node.id,
        nodeTitle: titleOf(node.id),
        message: '条件分支缺少表达式',
      });
    }
  }
  return issues;
}
