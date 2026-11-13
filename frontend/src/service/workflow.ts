import { get, post } from './http';
import type { WorkflowGraphJSON } from './types';

/**
 * 阶段 9 · M1a 工作流契约（对齐 idl/workflow/workflow.thrift）。
 *
 * 与旧契约的关键差异（2026-11 后端重写三态模型后）：
 *   - 所有 i64 ID 在 JSON 边界字符串化：id / space_id / commit_id 都是 string，严禁 Number()
 *   - list 返回分页壳 { items, total }，且不再携带画布（graph 只在 detail 的 schema_json 里）
 *   - 画布是整张图一个 JSON 文本（draft.schema_json），保存走 draft/save + 乐观锁 base_commit_id
 *   - 发布态没有 status 位：latest_version 为空 = 从未发布
 */

/** 工作流元信息（IDL WorkflowMeta） */
export interface WorkflowMeta {
  id: string;
  space_id: string;
  creator_id: string;
  name: string;
  /** DDL text 可空：后端可能下发空串 */
  description?: string;
  icon_uri?: string;
  /** '' = 从未发布；发布后是最新版本号（v1 / v2 …） */
  latest_version: string;
  created_at: number;
  updated_at: number;
}

/** 草稿工作区（IDL WorkflowDraft）：一个工作流一行，schema_json 是整张画布 */
export interface WorkflowDraftInfo {
  workflow_id: string;
  /** 最近一次保存对应的快照 commit；保存时作为 base_commit_id 回传做乐观锁 */
  commit_id: string;
  schema_json: string;
  created_at: number;
  updated_at: number;
}

export interface WorkflowDetail {
  meta: WorkflowMeta;
  draft: WorkflowDraftInfo;
}

/** 分页列表壳（IDL WorkflowListData） */
export interface WorkflowListData {
  items: WorkflowMeta[];
  total: number;
}

/** 已发布版本（IDL WorkflowVersion）：不可变，schema_json 是发布时的画布全文 */
export interface WorkflowVersionInfo {
  id: string;
  workflow_id: string;
  version: string;
  commit_id: string;
  description?: string;
  creator_id: string;
  created_at: number;
  schema_json: string;
}

/** 草稿 commit 快照（IDL WorkflowSnapshot），调试回放 / 溯源用 */
export interface WorkflowSnapshotInfo {
  id: string;
  workflow_id: string;
  commit_id: string;
  /** 0 = 首个提交 */
  base_commit_id: string;
  schema_json: string;
  message: string;
  /** 1 保存 2 试运行 3 发布 */
  kind: number;
  creator_id: string;
  created_at: number;
}

/** 发布态派生：latest_version 空 = 草稿（列表卡片 / 技能挂载共用，别在页面各写一遍） */
export function wfStatusOf(meta: WorkflowMeta): 'draft' | 'published' {
  return meta.latest_version ? 'published' : 'draft';
}

/**
 * 画布 JSON → WorkflowGraphJSON，解析失败按空画布处理。
 * schema_json 是手编 JSON 文本，脏数据不能崩编辑器。
 */
export function parseGraphSchema(schema: string): WorkflowGraphJSON {
  try {
    const graph = JSON.parse(schema) as WorkflowGraphJSON;
    if (Array.isArray(graph?.nodes) && Array.isArray(graph?.edges))
      return graph;
  } catch {
    // 落到兜底
  }
  return { nodes: [], edges: [] };
}

export const workflowApi = {
  // space_id 是雪花 ID（i64 的字符串形态），全链路按 string 传递，严禁 Number() 转换
  list: (spaceId: string) =>
    get<WorkflowListData>(
      `/workflow/list?space_id=${encodeURIComponent(spaceId)}`,
    ),
  get: (workflowId: string) =>
    get<WorkflowDetail>(
      `/workflow/get?workflow_id=${encodeURIComponent(workflowId)}`,
    ),
  create: (payload: { space_id: string; name: string; description?: string }) =>
    post<WorkflowMeta>('/workflow/create', payload),
  remove: (workflowId: string) =>
    post<null>('/workflow/delete', { workflow_id: workflowId }),

  /** 保存草稿并追加 kind=1 快照；base_commit_id 与当前不一致时后端报冲突（乐观锁） */
  saveDraft: (payload: {
    workflow_id: string;
    schema_json: string;
    message?: string;
    base_commit_id?: string;
  }) => post<{ commit_id: string }>('/workflow/draft/save', payload),

  /** 发布：commit_id 缺省时由后端先落一条 kind=3 快照再生成 v{n} */
  publish: (payload: {
    workflow_id: string;
    commit_id?: string;
    description?: string;
  }) =>
    post<{ version: WorkflowVersionInfo; commit_id: string }>(
      '/workflow/publish',
      payload,
    ),
  listVersions: (workflowId: string) =>
    get<WorkflowVersionInfo[]>(
      `/workflow/version/list?workflow_id=${encodeURIComponent(workflowId)}`,
    ),
  listSnapshots: (workflowId: string, limit?: number) => {
    const query = new URLSearchParams({
      workflow_id: encodeURIComponent(workflowId),
    });
    if (limit) query.set('limit', String(limit));
    return get<WorkflowSnapshotInfo[]>(
      `/workflow/snapshot/list?${query.toString()}`,
    );
  },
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
