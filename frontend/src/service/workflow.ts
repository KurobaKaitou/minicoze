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
 *
 * M2 起是「包络双表示」：{ editor: FlowGram 原生 graph, executor: 执行器画布 }——
 * editor 保真（14 种节点全保留），executor 供执行器试运行（仅 start/end/echo/condition）。
 * 旧画布（根即 FlowGram graph，无 executor）兼容读取。
 */
export function parseGraphSchema(schema: string): WorkflowGraphJSON {
  try {
    const doc = JSON.parse(schema) as Record<string, unknown>;
    // 包络：editor 键优先（编辑器内容原样保真）
    const editor = doc?.editor as WorkflowGraphJSON | undefined;
    if (Array.isArray(editor?.nodes) && Array.isArray(editor?.edges)) {
      return editor;
    }
    // 旧画布：根即 FlowGram graph（节点带 position 是编辑器形态的标志）
    const root = doc as unknown as WorkflowGraphJSON;
    if (
      Array.isArray(root?.nodes) &&
      Array.isArray(root?.edges) &&
      root.nodes.every((n) => 'position' in n)
    ) {
      return root;
    }
  } catch {
    // 落到兜底
  }
  return { nodes: [], edges: [] };
}

// ---------------- M2：画布契约转换（FlowGram graph ↔ executor Canvas） ----------------

/**
 * 执行器画布（对齐 domain/workflow/executor 的 Canvas 契约）：
 * M2 支持的节点类型 = start / end / condition / echo。
 * FlowGram 的 text 节点映射为 echo（config.value ← data.content）。
 */
export interface ExecutorCanvasNode {
  id: string;
  type: string;
  config: Record<string, unknown>;
}

export interface ExecutorCanvas {
  nodes: ExecutorCanvasNode[];
  edges: { source: string; target: string }[];
}

/** 编辑器节点类型 → 执行器节点类型映射；不在表内的类型 M2 试运行不支持 */
const EXECUTOR_TYPE_MAP: Record<string, string> = {
  start: 'start',
  end: 'end',
  condition: 'condition',
  text: 'echo',
};

/** FlowGram graph → 执行器画布：不支持的节点与其连线被剔除（试运行会据此报错，M3 补齐后放开） */
export function toExecutorCanvas(graph: WorkflowGraphJSON): ExecutorCanvas {
  const supported = new Set(Object.keys(EXECUTOR_TYPE_MAP));
  const kept = graph.nodes.filter((n) => supported.has(n.type));
  const keptIds = new Set(kept.map((n) => n.id));
  const nodes = kept.map((n) => ({
    id: n.id,
    type: EXECUTOR_TYPE_MAP[n.type],
    config: (n.data ?? {}) as Record<string, unknown>,
  }));
  const edges = graph.edges
    .filter((e) => keptIds.has(e.sourceNodeID) && keptIds.has(e.targetNodeID))
    .map((e) => ({ source: e.sourceNodeID, target: e.targetNodeID }));
  return { nodes, edges };
}

/** 保存时的 schema_json 包络：editor 原样保真 + executor 供试运行 */
export function buildWorkflowDoc(graph: WorkflowGraphJSON): string {
  return JSON.stringify({ editor: graph, executor: toExecutorCanvas(graph) });
}

/** 被剔除的（M2 暂不支持试运行的）节点清单，用于试运行前的提示 */
export function unsupportedNodesOf(graph: WorkflowGraphJSON): {
  id: string;
  type: string;
  title: string;
}[] {
  const supported = new Set(Object.keys(EXECUTOR_TYPE_MAP));
  return graph.nodes
    .filter((n) => !supported.has(n.type))
    .map((n) => ({
      id: n.id,
      type: n.type,
      title: String(n.data?.title ?? n.type),
    }));
}

// ---------------- M2：试运行与执行追踪（POST /workflow/run + GET /workflow/execution/detail） ----------------

/** 执行状态（DDL：1 running 2 success 3 failed 4 cancelled） */
export const EXECUTION_STATUS = {
  RUNNING: 1,
  SUCCESS: 2,
  FAILED: 3,
  CANCELLED: 4,
} as const;

/** 节点状态（DDL：1 running 2 ok 3 failed 4 skipped） */
export const NODE_RUN_STATUS = {
  RUNNING: 1,
  OK: 2,
  FAILED: 3,
  SKIPPED: 4,
} as const;

export interface WorkflowExecutionInfo {
  id: string;
  workflow_id: string;
  commit_id: string;
  /** 1 试运行 2 正式 3 评测 */
  kind: number;
  status: number;
  input_json: string;
  output_json: string;
  error?: string;
  creator_id: string;
  started_at: number;
  finished_at: number;
}

export interface NodeExecutionInfo {
  id: string;
  execution_id: string;
  node_id: string;
  node_type: string;
  seq: number;
  status: number;
  input_json: string;
  output_json: string;
  error?: string;
  started_at: number;
  finished_at: number;
}

export interface WorkflowExecutionDetail {
  execution: WorkflowExecutionInfo;
  nodes: NodeExecutionInfo[];
}

export interface RunWorkflowResult {
  execution: WorkflowExecutionInfo;
  output_json: string;
  /** = 画布节点数 */
  node_total: number;
  /** 分支没走到的节点数 */
  node_skipped: number;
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

  /** 试运行（M2 同步执行）：commit_id 缺省 = 草稿当前画布；input_json 是 start 节点入参 */
  run: (payload: {
    workflow_id: string;
    commit_id?: string;
    input_json?: string;
  }) => post<RunWorkflowResult>('/workflow/run', payload),

  /** 执行详情（含节点时间线，按 seq 升序） */
  getExecution: (executionId: string) =>
    get<WorkflowExecutionDetail>(
      `/workflow/execution/detail?execution_id=${encodeURIComponent(executionId)}`,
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
