import { get, post } from './http';
import type { WorkflowGraphJSON, WorkflowNodeJSON } from './types';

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

// ---------------- M2：画布契约转换（FlowGram graph ↔ 混合 schema） ----------------

/**
 * schema_json 存储格式（M2 定案）：**根 = 执行器 Canvas**，节点/边各多挂一个
 * executor 忽略的 `editor` 字段存 FlowGram 原样。
 *
 * 为什么不是 {editor, executor} 包络：后端 RunWorkflow 把 schema_json 根直接
 * ParseCanvas，包络根没有 nodes → 试运行必报 "canvas has no nodes"。
 * 混合格式让保存/加载/试运行三方共用一份 JSON：
 *   - 后端：根级解析，只读 id/type/config（未知字段 Go 反序列化忽略）
 *   - 编辑器：读 nodes[].editor 无损还原（不支持试运行的节点也保真）
 *   - 兼容读取：旧包络、旧原生 FlowGram 根两种历史格式
 */

/** 执行器画布节点（对齐 domain/workflow/executor 的 Graph 契约；editor 为前端扩展） */
export interface ExecutorCanvasNode {
  id: string;
  type: string;
  config: Record<string, unknown>;
  /** executor 忽略；编辑器还原用（FlowGram 节点原样：position/data） */
  editor?: Record<string, unknown>;
}

export interface ExecutorCanvasEdge {
  source: string;
  target: string;
  /** executor 忽略；编辑器还原用 */
  editor?: { sourceNodeID: string; targetNodeID: string };
}

export interface ExecutorCanvas {
  nodes: ExecutorCanvasNode[];
  edges: ExecutorCanvasEdge[];
}

/** 编辑器节点类型 → 执行器节点类型映射；不在表内的类型 M2 试运行不支持 */
const EXECUTOR_TYPE_MAP: Record<string, string> = {
  start: 'start',
  end: 'end',
  condition: 'condition',
  text: 'echo',
};

/** 执行器类型 → 编辑器类型（旧执行器快照/后端种子画布还原用） */
const EDITOR_TYPE_MAP: Record<string, string> = {
  start: 'start',
  end: 'end',
  condition: 'condition',
  echo: 'text',
};

/** 条件分支里的一条比较规则（op 枚举对齐 executor：eq/ne/gt/gte/lt/lte/exists/empty） */
export interface ConditionRule {
  left: string;
  op: string;
  /** exists/empty 不需要右值 */
  right?: string;
}

/** 条件分支的一条分支：target = 该节点一条出边的目标节点 id；未覆盖的出边 = else */
export interface ConditionBranch {
  target: string;
  /** 缺省 and */
  group?: 'and' | 'or';
  conditions: ConditionRule[];
}

/** condition 节点的 branches：只保留 target 仍是现存出边的分支（删边后的脏数据不出画布） */
function conditionBranchesOf(
  node: WorkflowNodeJSON,
  graph: WorkflowGraphJSON,
): ConditionBranch[] {
  const raw = Array.isArray(node.data?.branches)
    ? (node.data.branches as ConditionBranch[])
    : [];
  const outTargets = new Set(
    graph.edges
      .filter((e) => e.sourceNodeID === node.id)
      .map((e) => e.targetNodeID),
  );
  return raw.filter(
    (b) => b && outTargets.has(b.target) && Array.isArray(b.conditions),
  );
}

/** 编辑器节点 data → executor config（逐类型映射；字段错位会静默输出 null，所以集中在这） */
function executorConfigOf(
  node: WorkflowNodeJSON,
  graph: WorkflowGraphJSON,
): Record<string, unknown> {
  switch (node.type) {
    case 'text':
      // executor echo 读 config.value；编辑器表单字段是 template
      return { value: node.data?.template ?? '' };
    case 'condition':
      return { branches: conditionBranchesOf(node, graph) };
    default:
      // start/end 不读业务 config；其余类型不会被转进 executor 子树
      return {};
  }
}

/** FlowGram graph → 混合 schema：不支持的节点只留在 editor 字段，executor 子树剔除 */
export function toCanvasDoc(graph: WorkflowGraphJSON): ExecutorCanvas {
  const supported = new Set(Object.keys(EXECUTOR_TYPE_MAP));
  const kept = graph.nodes.filter((n) => supported.has(n.type));
  const keptIds = new Set(kept.map((n) => n.id));
  const nodes: ExecutorCanvasNode[] = kept.map((n) => ({
    id: n.id,
    type: EXECUTOR_TYPE_MAP[n.type],
    config: executorConfigOf(n, graph),
    editor: n as unknown as Record<string, unknown>,
  }));
  const edges: ExecutorCanvasEdge[] = graph.edges
    .filter((e) => keptIds.has(e.sourceNodeID) && keptIds.has(e.targetNodeID))
    .map((e) => ({
      source: e.sourceNodeID,
      target: e.targetNodeID,
      editor: { sourceNodeID: e.sourceNodeID, targetNodeID: e.targetNodeID },
    }));
  return { nodes, edges };
}

/** 保存用的 schema_json 文本（根 = executor Canvas + editor 保真字段） */
export function toCanvasDocJSON(graph: WorkflowGraphJSON): string {
  return JSON.stringify(toCanvasDoc(graph));
}

/** 执行器节点 → 编辑器节点（无 editor 字段的旧快照/后端种子兜底还原） */
function editorNodeFromExecutor(
  node: ExecutorCanvasNode,
  index: number,
): WorkflowNodeJSON {
  if (node.editor) return node.editor as unknown as WorkflowNodeJSON;
  const type = EDITOR_TYPE_MAP[node.type] ?? node.type;
  const x = 120 + index * 240;
  const data: Record<string, unknown> = { title: '' };
  if (node.type === 'echo') {
    data.title = '文本处理';
    data.template = String(node.config?.value ?? '');
  } else if (node.type === 'condition') {
    data.title = '条件分支';
    data.branches = node.config?.branches ?? [];
  } else if (node.type === 'start') {
    data.title = '开始';
    data.inputs = [];
  } else if (node.type === 'end') {
    data.title = '结束';
    data.outputs = '';
  }
  return {
    id: node.id,
    type,
    position: { x, y: 200 },
    data,
  } as WorkflowNodeJSON;
}

function isFlowGramGraph(value: unknown): value is WorkflowGraphJSON {
  const g = value as WorkflowGraphJSON | undefined;
  return Array.isArray(g?.nodes) && Array.isArray(g?.edges);
}

/**
 * schema_json 文本 → WorkflowGraphJSON，解析失败按空画布处理。
 * 兼容三种历史格式：旧包络 {editor, executor}、旧原生 FlowGram 根、混合 schema（现行）。
 */
export function parseGraphSchema(schema: string): WorkflowGraphJSON {
  try {
    const doc = JSON.parse(schema) as Record<string, unknown>;
    // 1) 旧包络：editor 键保真
    if (isFlowGramGraph(doc?.editor)) {
      return doc.editor as WorkflowGraphJSON;
    }
    // 2) 旧原生：根即 FlowGram graph（节点带 position 是编辑器形态的标志）
    if (isFlowGramGraph(doc) && doc.nodes.every((n) => n && 'position' in n)) {
      return doc;
    }
    // 3) 现行混合 schema / 纯执行器画布：根 = executor Canvas
    if (
      Array.isArray(doc?.nodes) &&
      Array.isArray(doc?.edges) &&
      doc.nodes.every((n) => n && !('position' in n))
    ) {
      const canvas = doc as unknown as ExecutorCanvas;
      return {
        nodes: canvas.nodes.map((n, i) => editorNodeFromExecutor(n, i)),
        edges: canvas.edges
          .filter((e) => e && e.source && e.target)
          .map(
            (e) =>
              e.editor ?? { sourceNodeID: e.source, targetNodeID: e.target },
          ),
      };
    }
  } catch {
    // 落到兜底
  }
  return { nodes: [], edges: [] };
}

/** 新工作流的最小种子画布：start → end（create 后首次 saveDraft 用，保证画布可编排可试跑） */
export function seedCanvasDoc(): string {
  const graph: WorkflowGraphJSON = {
    nodes: [
      {
        id: 'start',
        type: 'start',
        position: { x: 120, y: 220 },
        data: { title: '开始', inputs: [] },
      },
      {
        id: 'end',
        type: 'end',
        position: { x: 680, y: 220 },
        data: { title: '结束', outputs: '' },
      },
    ],
    edges: [{ sourceNodeID: 'start', targetNodeID: 'end' }],
  };
  return toCanvasDocJSON(graph);
}

/** 编辑器加载补种：画布缺 start/end 时注入缺失端点（落在已有节点包围盒外侧） */
export function withEndpointSeeds(graph: WorkflowGraphJSON): WorkflowGraphJSON {
  const has = (t: string) => graph.nodes.some((n) => n.type === t);
  if (has('start') && has('end')) return graph;
  const nodes = [...graph.nodes];
  const edges = [...graph.edges];
  const first = graph.nodes[0];
  const last = graph.nodes[graph.nodes.length - 1];
  const xs = graph.nodes.map((n) => n.position?.x ?? 0);
  const minX = graph.nodes.length ? Math.min(...xs) : 120;
  const maxX = graph.nodes.length ? Math.max(...xs) : 680;
  const minY = graph.nodes.length
    ? Math.min(...graph.nodes.map((n) => n.position?.y ?? 220))
    : 220;

  if (!has('start')) {
    nodes.unshift({
      id: 'start',
      type: 'start',
      position: { x: minX - 260, y: minY },
      data: { title: '开始', inputs: [] },
    });
    // 连到补种前的第一个节点；空画布时不连（两端都缺时下面会连 start→end）
    if (first) edges.unshift({ sourceNodeID: 'start', targetNodeID: first.id });
  }
  if (!has('end')) {
    nodes.push({
      id: 'end',
      type: 'end',
      position: { x: maxX + 260, y: minY },
      data: { title: '结束', outputs: '' },
    });
    // 连补种前的最后一个节点（不是刚种进去的 start）
    if (last && last.type !== 'start') {
      edges.push({ sourceNodeID: last.id, targetNodeID: 'end' });
    }
  }
  // 原画布为空且两端都缺：至少连一条 start→end，避免端点孤立
  if (
    graph.nodes.length === 0 &&
    !edges.some((e) => e.sourceNodeID === 'start')
  ) {
    edges.push({ sourceNodeID: 'start', targetNodeID: 'end' });
  }
  return { nodes, edges };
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

/** 执行状态（DDL：0 running 1 success 2 failed 3 cancelled —— 0 起始，default 坑修复时定的，无 default） */
export const EXECUTION_STATUS = {
  RUNNING: 0,
  SUCCESS: 1,
  FAILED: 2,
  CANCELLED: 3,
} as const;

/** 节点状态（DDL：0 running 1 success 2 failed 3 skipped —— 同上 0 起始） */
export const NODE_RUN_STATUS = {
  RUNNING: 0,
  OK: 1,
  FAILED: 2,
  SKIPPED: 3,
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
  // 端点数量对齐 executor（canvas.go）：恰 1 个 start、≥1 个 end，否则试运行必挂
  const starts = graph.nodes.filter((n) => n.type === 'start');
  const ends = graph.nodes.filter((n) => n.type === 'end');
  if (starts.length !== 1) {
    issues.push({
      nodeId: starts[0]?.id ?? '',
      nodeTitle: '画布',
      message: `画布必须恰好有一个开始节点（当前 ${starts.length} 个）`,
    });
  }
  if (ends.length === 0) {
    issues.push({
      nodeId: '',
      nodeTitle: '画布',
      message: '画布至少需要一个结束节点',
    });
  }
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
    if (node.type === 'condition') {
      // 分支约束对齐 executor（canvas.go:151-159）：branch.target 必须是现存出边，
      // 且恰好剩一条未配置件出边作为 else
      const branches = Array.isArray(node.data?.branches)
        ? (node.data.branches as ConditionBranch[])
        : [];
      const outEdges = graph.edges.filter((e) => e.sourceNodeID === node.id);
      const outTargets = new Set(outEdges.map((e) => e.targetNodeID));
      const covered = new Set<string>();
      for (const b of branches) {
        if (!outTargets.has(b.target)) {
          issues.push({
            nodeId: node.id,
            nodeTitle: titleOf(node.id),
            message: '分支指向的节点已不与当前节点相连，请重新配置',
          });
        }
        covered.add(b.target);
      }
      const elseCount = outTargets.size - covered.size;
      if (elseCount !== 1) {
        issues.push({
          nodeId: node.id,
          nodeTitle: titleOf(node.id),
          message: `条件分支需要恰好一条未配置件的出边作为 else（当前 ${elseCount} 条）`,
        });
      }
    }
  }
  return issues;
}
