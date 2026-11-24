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
  /**
   * 编辑器专属节点（便签 note）：executor 忽略此顶层字段（Go 反序列化丢弃未知键），
   * 不进执行子树——执行器 ParseCanvas 会拒绝未知节点类型，所以不能混进 nodes。
   */
  notes?: ExecutorCanvasNote[];
}

/** 便签（仅编辑器）：整份 FlowGram 节点 JSON 原样保存 */
export interface ExecutorCanvasNote {
  id: string;
  type: 'note';
  position: { x: number; y: number };
  data: Record<string, unknown>;
}

/** 仅编辑器可见、不参与执行/校验的类型（与 nodes/constants 的 EDITOR_ONLY_TYPES 对齐） */
const EDITOR_ONLY_TYPES = new Set(['note']);

/**
 * 编辑器节点类型 → 执行器节点类型映射。
 *
 * 阶段 9 M3 接入 llm / knowledge / plugin 三种真实现节点，第二批补 code（JS，goja）/ http；
 * intent / database / variable-* / message 仍只留在 editor 字段（不进执行器子树，试运行前会提示）。
 * 契约见 backend/domain/workflow/executor（node_config.go 校验 / vars.go 变量）。
 */
const EXECUTOR_TYPE_MAP: Record<string, string> = {
  start: 'start',
  end: 'end',
  condition: 'condition',
  text: 'echo',
  llm: 'llm',
  knowledge: 'knowledge',
  plugin: 'plugin',
  code: 'code',
  http: 'http',
  // 变量节点：编辑器类型与执行器类型同名（config 直接由面板字段生成）
  'variable-assign': 'variable-assign',
  'variable-agg': 'variable-agg',
};

/** 执行器类型 → 编辑器类型（旧执行器快照/后端种子画布还原用） */
const EDITOR_TYPE_MAP: Record<string, string> = {
  start: 'start',
  end: 'end',
  condition: 'condition',
  echo: 'text',
  llm: 'llm',
  knowledge: 'knowledge',
  plugin: 'plugin',
  code: 'code',
  http: 'http',
  'variable-assign': 'variable-assign',
  'variable-agg': 'variable-agg',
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

/** 开始节点声明的一条入参（= executor 的 config.inputs 元素） */
export interface StartInputInfo {
  name: string;
  type: string;
  required: boolean;
  default: string;
}

interface StartInputDecl {
  name?: string;
  type?: string;
  required?: boolean;
  default?: unknown;
}

/**
 * 开始节点的入参声明（前端唯一出处）：
 * executor 用它做 `{{input.x}}` 的编译期校验与必填检查，试运行面板用它提示缺参。
 */
export function startInputsOf(node: WorkflowNodeJSON): StartInputInfo[] {
  const raw = Array.isArray(node.data?.inputs)
    ? (node.data.inputs as StartInputDecl[])
    : [];
  return raw
    .filter((item) => item && String(item.name ?? '').trim() !== '')
    .map((item) => ({
      name: String(item.name).trim(),
      type: String(item.type ?? 'string'),
      required: Boolean(item.required),
      default: String(item.default ?? ''),
    }));
}

/** 字符串化 + 去空：多选 ID 一律按 string 传（i64 雪花 ID 严禁 Number()） */
function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item)).filter((item) => item !== '');
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

/** llm：必填字段永远下发（让后端报清晰的配置错误），可选项有值才下发 */
function llmConfigOf(node: WorkflowNodeJSON): Record<string, unknown> {
  const config: Record<string, unknown> = {
    model_id: String(node.data?.model_id ?? ''),
    prompt: String(node.data?.prompt ?? ''),
  };
  const systemPrompt = String(node.data?.system_prompt ?? '').trim();
  if (systemPrompt) config.system_prompt = systemPrompt;
  const temperature = asNumber(node.data?.temperature);
  if (temperature !== undefined) config.temperature = temperature;
  const topP = asNumber(node.data?.top_p);
  if (topP !== undefined) config.top_p = topP;
  const maxTokens = asNumber(node.data?.max_tokens);
  if (maxTokens !== undefined) config.max_tokens = maxTokens;
  return config;
}

/** knowledge：knowledge_ids 是数组（多库检索），query 支持 {{变量}} */
function knowledgeConfigOf(node: WorkflowNodeJSON): Record<string, unknown> {
  const config: Record<string, unknown> = {
    knowledge_ids: asStringArray(node.data?.knowledge_ids),
    query: String(node.data?.query ?? ''),
  };
  const topK = asNumber(node.data?.top_k);
  if (topK !== undefined) config.top_k = topK;
  const minRerank = asNumber(node.data?.min_rerank);
  if (minRerank !== undefined) config.min_rerank = minRerank;
  return config;
}

/** plugin：tool_id / tool_name 二选一，都不给时后端按「插件只有一个工具」推断 */
function pluginConfigOf(node: WorkflowNodeJSON): Record<string, unknown> {
  const config: Record<string, unknown> = {
    plugin_id: String(node.data?.plugin_id ?? ''),
  };
  const toolId = String(node.data?.tool_id ?? '').trim();
  if (toolId) config.tool_id = toolId;
  const toolName = String(node.data?.tool_name ?? '').trim();
  if (toolName) config.tool_name = toolName;
  const params = String(node.data?.params ?? '').trim();
  if (params) config.params = params;
  return config;
}

/** code：language 只有 javascript（后端 goja 解释器），code 必填（语法错误在执行器编译期就报） */
function codeConfigOf(node: WorkflowNodeJSON): Record<string, unknown> {
  return {
    language: String(node.data?.language ?? 'javascript'),
    code: String(node.data?.code ?? ''),
  };
}

/** http：method 默认 GET；url 必填且可含 {{变量}}；body 有值才下发（POST/PUT 用） */
function httpConfigOf(node: WorkflowNodeJSON): Record<string, unknown> {
  const config: Record<string, unknown> = {
    method: String(node.data?.method ?? 'GET'),
    url: String(node.data?.url ?? ''),
  };
  const body = String(node.data?.body ?? '').trim();
  if (body) config.body = body;
  return config;
}

/** 编辑器节点 data → executor config（逐类型映射；字段错位会静默输出 null，所以集中在这） */
function executorConfigOf(
  node: WorkflowNodeJSON,
  graph: WorkflowGraphJSON,
): Record<string, unknown> {
  switch (node.type) {
    case 'start':
      return { inputs: startInputsOf(node) };
    case 'text':
      // executor echo 读 config.value；编辑器表单字段是 template
      return { value: node.data?.template ?? '' };
    case 'condition':
      return { branches: conditionBranchesOf(node, graph) };
    case 'llm':
      return llmConfigOf(node);
    case 'knowledge':
      return knowledgeConfigOf(node);
    case 'plugin':
      return pluginConfigOf(node);
    case 'code':
      return codeConfigOf(node);
    case 'http':
      return httpConfigOf(node);
    case 'variable-assign':
      return { assignments: assignItemsOf(node) };
    case 'variable-agg':
      return { groups: aggGroupsOf(node) };
    default:
      // end 不读业务 config；其余类型不会被转进 executor 子树
      return {};
  }
}

/** FlowGram graph → 混合 schema：不支持的节点只留在 editor 字段，executor 子树剔除；便签进根级 notes */
export function toCanvasDoc(graph: WorkflowGraphJSON): ExecutorCanvas {
  const supported = new Set(Object.keys(EXECUTOR_TYPE_MAP));
  const kept = graph.nodes.filter(
    (n) => supported.has(n.type) && !EDITOR_ONLY_TYPES.has(n.type),
  );
  const notes = graph.nodes.filter((n) =>
    EDITOR_ONLY_TYPES.has(n.type),
  ) as unknown as ExecutorCanvasNote[];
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
  return notes.length > 0 ? { nodes, edges, notes } : { nodes, edges };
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
  const config = node.config ?? {};
  const data: Record<string, unknown> = { title: '' };
  switch (node.type) {
    case 'echo':
      data.title = '文本处理';
      data.template = String(config.value ?? '');
      break;
    case 'condition':
      data.title = '条件分支';
      data.branches = config.branches ?? [];
      break;
    case 'start':
      data.title = '开始';
      data.inputs = Array.isArray(config.inputs) ? config.inputs : [];
      break;
    case 'end':
      data.title = '结束';
      data.outputs = '';
      break;
    case 'llm':
      data.title = '大模型';
      data.model_id = String(config.model_id ?? '');
      data.prompt = String(config.prompt ?? '');
      data.system_prompt = String(config.system_prompt ?? '');
      if (typeof config.temperature === 'number')
        data.temperature = config.temperature;
      if (typeof config.top_p === 'number') data.top_p = config.top_p;
      if (typeof config.max_tokens === 'number')
        data.max_tokens = config.max_tokens;
      break;
    case 'knowledge':
      data.title = '知识库';
      data.knowledge_ids = asStringArray(config.knowledge_ids);
      data.query = String(config.query ?? '');
      if (typeof config.top_k === 'number') data.top_k = config.top_k;
      if (typeof config.min_rerank === 'number')
        data.min_rerank = config.min_rerank;
      break;
    case 'plugin':
      data.title = '插件';
      data.plugin_id = String(config.plugin_id ?? '');
      data.tool_id = String(config.tool_id ?? '');
      data.tool_name = String(config.tool_name ?? '');
      data.params = String(config.params ?? '');
      break;
    case 'code':
      data.title = '代码';
      data.language = String(config.language ?? 'javascript');
      data.code = String(config.code ?? '');
      break;
    case 'http':
      data.title = 'HTTP 请求';
      data.method = String(config.method ?? 'GET');
      data.url = String(config.url ?? '');
      data.body = String(config.body ?? '');
      break;
    case 'variable-assign':
      // 执行器 config 是 {assignments:[{name,value}]}，编辑器 data 同名
      data.title = '变量赋值';
      data.assignments = Array.isArray(config.assignments)
        ? config.assignments
        : [];
      break;
    case 'variable-agg':
      data.title = '变量聚合';
      data.groups = Array.isArray(config.groups) ? config.groups : [];
      break;
    default:
      break;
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
      const editorNodes = canvas.nodes.map((n, i) =>
        editorNodeFromExecutor(n, i),
      );
      // 根级 notes（便签）原样还原为编辑器节点
      const noteNodes = Array.isArray(canvas.notes)
        ? (canvas.notes as unknown as WorkflowNodeJSON[]).filter(
            (n) => n && n.id && n.type === 'note',
          )
        : [];
      return {
        nodes: [...editorNodes, ...noteNodes],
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

/**
/** 试运行预置高亮范围：executor 子树节点 id（运行开始时全部置 running） */
export function executableNodeIdsOf(graph: WorkflowGraphJSON): string[] {
  const supported = new Set(Object.keys(EXECUTOR_TYPE_MAP));
  return graph.nodes
    .filter((n) => supported.has(n.type) && !EDITOR_ONLY_TYPES.has(n.type))
    .map((n) => n.id);
}

/**
 * 被剔除的（当前还不能试运行的）节点清单，用于试运行前的提示。
 * M3 已支持：start / end / condition / text / llm / knowledge / plugin / code / http。
 */
export function unsupportedNodesOf(graph: WorkflowGraphJSON): {
  id: string;
  type: string;
  title: string;
}[] {
  const supported = new Set(Object.keys(EXECUTOR_TYPE_MAP));
  return graph.nodes
    .filter((n) => !supported.has(n.type) && !EDITOR_ONLY_TYPES.has(n.type))
    .map((n) => ({
      id: n.id,
      type: n.type,
      title: String(n.data?.title ?? n.type),
    }));
}

// ---------------- 变量系统：输出名表 / 上游收集 / 模板解析（契约 §2 §3） ----------------

/**
 * 每种节点的输出变量名 = executor 的 output 键（= executor/vars.go 的 Outputs()）。
 * `start` 不在此表：它的可引用变量来自用户声明的入参名。
 * 这张表是**唯一事实来源**：变量补全（VariableTextarea）与保存前校验（validateGraph）共用。
 */
const EXECUTOR_OUTPUTS: Record<string, string[]> = {
  llm: ['answer'],
  knowledge: ['chunks'],
  plugin: ['result'],
  code: ['result'],
  http: ['body', 'status'],
  text: ['value'],
  condition: ['branch'],
};

/** 上游可引用变量（变量补全浮层的一条） */
export interface UpstreamVar {
  nodeId: string;
  nodeTitle: string;
  name: string;
  /** 变量类型徽标（string/array/boolean…，start 入参用声明值，其余按节点输出表） */
  type?: string;
}

/** 每种节点输出的类型徽标（展示用；与 EXECUTOR_OUTPUTS 一一对应） */
const OUTPUT_TYPES: Record<string, string> = {
  llm: 'string',
  knowledge: 'array',
  plugin: 'string',
  code: 'string',
  http: 'string',
  text: 'string',
  condition: 'string',
};

/** 开始节点声明的入参名 */
function declaredInputNamesOf(node: WorkflowNodeJSON): string[] {
  return startInputsOf(node)
    .map((item) => String(item.name ?? '').trim())
    .filter(Boolean);
}

/** 变量赋值节点的一条赋值（name 必须是标识符；value 是模板，支持 {{上游变量}}） */
export interface VariableAssignItem {
  name: string;
  value: string;
}

/** 变量聚合节点的一组候选（按顺序取第一个非空） */
export interface VariableAggGroup {
  key: string;
  values: string[];
}

/**
 * 变量名约束，对齐后端 executor/node_variable.go 的 validateVariableName：
 * 标识符（字母或下划线开头，字母数字下划线，≤64），且不能叫 warnings
 * （那是 warnings 降级提示的保留 key）。
 */
export const VARIABLE_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

export function variableNameError(name: string): string | null {
  if (!VARIABLE_NAME_RE.test(name)) {
    return '只能用字母、数字、下划线，且不能以数字开头';
  }
  if (name === 'warnings') return 'warnings 是保留名字（降级提示用）';
  return null;
}

/** 节点 data.assignments → 规整赋值列表（丢掉没填名字的行） */
export function assignItemsOf(node: WorkflowNodeJSON): VariableAssignItem[] {
  const raw = (node.data?.assignments ?? []) as VariableAssignItem[];
  return raw
    .filter((item) => item && String(item.name ?? '').trim())
    .map((item) => ({
      name: String(item.name ?? '').trim(),
      value: String(item.value ?? ''),
    }));
}

/** 节点 data.groups → 规整聚合组（丢掉没填 key 的组） */
export function aggGroupsOf(node: WorkflowNodeJSON): VariableAggGroup[] {
  const raw = (node.data?.groups ?? []) as VariableAggGroup[];
  return raw
    .filter((group) => group && String(group.key ?? '').trim())
    .map((group) => ({
      key: String(group.key ?? '').trim(),
      values: (group.values ?? []).map((value) => String(value ?? '')),
    }));
}

/** 某节点产出的变量名（start 用声明的入参名） */
export function outputsOfNode(node: WorkflowNodeJSON): string[] {
  if (node.type === 'start') return declaredInputNamesOf(node);
  // 变量节点的输出名由节点的配置决定（与后端 vars.go 的 Outputs() 同款规则）
  if (node.type === 'variable-assign') {
    return assignItemsOf(node).map((item) => item.name);
  }
  if (node.type === 'variable-agg') {
    return aggGroupsOf(node).map((group) => group.key);
  }
  return EXECUTOR_OUTPUTS[node.type] ?? [];
}

/** 变量的类型徽标：start 入参用声明类型，其余按节点输出表推断 */
export function varTypeOf(node: WorkflowNodeJSON, name: string): string {
  if (node.type === 'start') {
    const declared = startInputsOf(node).find((i) => i.name === name);
    if (declared) return declared.type;
  }
  return OUTPUT_TYPES[node.type] ?? 'string';
}

/** 沿连线反向 BFS 收集某节点的全部上游变量（离得近的排在前面） */
export function collectUpstreamVars(
  graph: WorkflowGraphJSON,
  nodeId: string,
): UpstreamVar[] {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const visited = new Set<string>();
  const queue = graph.edges
    .filter((e) => e.targetNodeID === nodeId)
    .map((e) => e.sourceNodeID);
  const result: UpstreamVar[] = [];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    if (visited.has(id)) continue;
    visited.add(id);
    const node = nodeById.get(id);
    if (!node) continue;
    const title = String(node.data?.title ?? node.type);
    for (const name of outputsOfNode(node)) {
      result.push({
        nodeId: id,
        nodeTitle: title,
        name,
        type: varTypeOf(node, name),
      });
    }
    for (const e of graph.edges) {
      if (e.targetNodeID === id) queue.push(e.sourceNodeID);
    }
  }
  return result;
}

const TEMPLATE_VAR_RE = /\{\{\s*([^{}\s][^{}]*?)\s*\}\}/g;

/** 模板文本里引用的变量名（去重，保持出现顺序） */
export function templateVarsOf(text: unknown): string[] {
  const source = String(text ?? '');
  const names: string[] = [];
  for (const match of source.matchAll(TEMPLATE_VAR_RE)) {
    const name = match[1].trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/**
 * 校验一段模板里的变量引用能否由上游解析（契约 §3），返回解析不到的原始写法。
 *
 * - `input` / `input.x`：要求上游有 start，且 x 在开始节点声明的入参里；
 * - `nodeId.name`：该节点必须是可达上游，且该类型确实产出 name；
 * - 裸名：必须在任一可达上游的产出里。
 */
function unresolvedVarsOf(
  node: WorkflowNodeJSON,
  text: unknown,
  graph: WorkflowGraphJSON,
): string[] {
  const tokens = templateVarsOf(text);
  if (tokens.length === 0) return [];
  const upstream = collectUpstreamVars(graph, node.id);
  const bareNames = new Set(upstream.map((v) => v.name));
  const byNode = new Map<string, Set<string>>();
  for (const item of upstream) {
    if (!byNode.has(item.nodeId)) byNode.set(item.nodeId, new Set());
    byNode.get(item.nodeId)?.add(item.name);
  }
  const startNode = graph.nodes.find((n) => n.type === 'start');
  const declaredInputs = new Set(
    startNode ? declaredInputNamesOf(startNode) : [],
  );
  return tokens.filter((token) => {
    if (token === 'input') return !startNode;
    if (token.startsWith('input.')) {
      return !startNode || !declaredInputs.has(token.slice('input.'.length));
    }
    const dot = token.indexOf('.');
    if (dot > 0) {
      const nodeId = token.slice(0, dot);
      const field = token.slice(dot + 1);
      return !byNode.get(nodeId)?.has(field);
    }
    return !bareNames.has(token);
  });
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
  /** LLM 节点的 usage 回填（非 llm 节点恒 0） */
  prompt_tokens: number;
  completion_tokens: number;
  /** micro-USD：定价快照 × usage，算式见 executor/ports.go 的 Pricing.CostMicroUSD */
  cost: number;
  started_at: number;
  finished_at: number;
}

export interface WorkflowExecutionDetail {
  execution: WorkflowExecutionInfo;
  nodes: NodeExecutionInfo[];
}

export interface RunWorkflowResult {
  execution: WorkflowExecutionInfo;
  /** M4 起执行是异步的：这里可能是空串，结果以 execution/detail 为准 */
  output_json: string;
  /** = 画布节点数 */
  node_total: number;
  /** 分支没走到的节点数 */
  node_skipped: number;
}

/** 节点级 span（M4）：一个画布节点一条，执行时间线读它 */
export interface NodeSpan {
  id: string;
  node_id: string;
  /** 目前恒为 node（llm 等子 span 后续用 parent_span_id 挂） */
  span_type: string;
  name: string;
  /** ok / error / degraded */
  status: string;
  /** 0 = 节点自己的 span；非 0 = 挂在某个节点 span 下的子 span（如 llm 调用） */
  parent_span_id?: string;
  start_at: number;
  end_at: number;
  duration_ms: number;
  prompt_tokens: number;
  completion_tokens: number;
  /** jsonb 文本：{node_type, seq, cost_ms, error} */
  meta: string;
}

export interface ExecutionSpanData {
  execution_id: string;
  /** 按 start_at 升序 */
  spans: NodeSpan[];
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

  /** 试运行：commit_id 缺省 = 草稿当前画布；input_json 是 start 节点入参。M4 起异步返回 running，用 pollExecution 等终态 */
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

  /** 节点级时间线（M4）：一个画布节点一条 node span，按 start_at 升序 */
  listExecutionSpans: (executionId: string) =>
    get<ExecutionSpanData>(
      `/workflow/execution/spans?execution_id=${encodeURIComponent(executionId)}`,
    ),

  /** 取消执行（M4）：只对 running 生效；落 cancelled 终态并中断后台执行 */
  cancelExecution: (executionId: string) =>
    post<null>('/workflow/execution/cancel', { execution_id: executionId }),
};

/**
 * 轮询执行详情直到终态（M4 起后端异步执行，`/run` 立即返回 running）。
 *
 * 对尚未异步化的后端也兼容：第一次请求就是终态，直接返回。
 * `onTick` 每轮都触发，页面据此实时刷新节点行与画布状态。
 */
export async function pollExecution(
  executionId: string,
  options: {
    /** 轮询间隔，默认 600ms */
    intervalMs?: number;
    /** 整体超时，默认 120s */
    timeoutMs?: number;
    onTick?: (detail: WorkflowExecutionDetail) => void;
  } = {},
): Promise<WorkflowExecutionDetail> {
  const interval = options.intervalMs ?? 600;
  const deadline = Date.now() + (options.timeoutMs ?? 120_000);
  for (;;) {
    const detail = await workflowApi.getExecution(executionId);
    options.onTick?.(detail);
    if (detail.execution.status !== EXECUTION_STATUS.RUNNING) return detail;
    if (Date.now() > deadline) {
      throw new Error('试运行超时（轮询 120s 仍未结束）');
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

/**
 * 订阅执行事件（M4 A1）。SSE 只是「加速器」：收到任意事件就让调用方刷新一次，
 * 终态仍由 pollExecution 兜底 —— 后端没启用 SSE 时 onerror 会直接关闭，不影响执行。
 * 返回取消订阅函数。
 */
export interface ExecutionWatchHandlers {
  /** 节点状态变化（前端据此拉一次 detail 刷新） */
  onNode?: () => void;
  /** 节点内的流式增量（LLM token 级） */
  onDelta?: (delta: { nodeId: string; seq: number; text: string }) => void;
}

export function watchExecution(
  executionId: string,
  handlers: ExecutionWatchHandlers,
): () => void {
  if (typeof EventSource === 'undefined') return () => {};
  const source = new EventSource(
    `/api/workflow/execution/stream?execution_id=${encodeURIComponent(executionId)}`,
  );
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    source.close();
  };
  source.onmessage = () => {
    if (!closed) handlers.onNode?.();
  };
  // 节点事件（A1 后端契约：每个节点状态变化一个具名事件）
  source.addEventListener('workflow.node', () => {
    if (!closed) handlers.onNode?.();
  });
  // 流式增量：data 形如 {"node_id":"l1","seq":1,"delta":"Hello"}
  source.addEventListener('workflow.node.delta', (event) => {
    if (closed) return;
    try {
      const raw = JSON.parse((event as MessageEvent<string>).data) as {
        node_id?: string;
        seq?: number;
        delta?: string;
      };
      const nodeId = String(raw.node_id ?? '');
      if (!nodeId) return;
      handlers.onDelta?.({
        nodeId,
        seq: Number(raw.seq ?? 0),
        text: String(raw.delta ?? ''),
      });
    } catch {
      // 坏事件忽略：增量只是体验，节点状态仍由 detail 兜底
    }
  });
  source.addEventListener('workflow.execution.end', close);
  source.onerror = close;
  return close;
}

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
    } else if (EDITOR_ONLY_TYPES.has(node.type)) {
      // 便签等编辑器专属节点：不连线、不参与执行，跳过全部校验
      continue;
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
    // 出边规则对齐 executor（canvas.go 的 outDegree 校验）：
    // 只有条件分支节点允许有多条出边，其余节点分叉会被后端拒绝
    if (node.type !== 'condition' && !EDITOR_ONLY_TYPES.has(node.type)) {
      const outCount = graph.edges.filter(
        (e) => e.sourceNodeID === node.id,
      ).length;
      if (outCount > 1) {
        issues.push({
          nodeId: node.id,
          nodeTitle: titleOf(node.id),
          message: `节点有 ${outCount} 条出边：只有条件分支可以分叉，请改用条件分支或删掉多余连线`,
        });
      }
    }
    if (node.type === 'llm') {
      if (!String(node.data?.model_id ?? '').trim()) {
        issues.push({
          nodeId: node.id,
          nodeTitle: titleOf(node.id),
          message: '大模型节点未选择模型',
        });
      }
      if (!String(node.data?.prompt ?? '').trim()) {
        issues.push({
          nodeId: node.id,
          nodeTitle: titleOf(node.id),
          message: '大模型节点提示词不能为空',
        });
      }
    }
    if (node.type === 'knowledge') {
      // 契约（executor/canvas.go）：knowledge_ids 至少 1 个、query 必填
      if (asStringArray(node.data?.knowledge_ids).length === 0) {
        issues.push({
          nodeId: node.id,
          nodeTitle: titleOf(node.id),
          message: '知识库节点未选择知识库',
        });
      }
      if (!String(node.data?.query ?? '').trim()) {
        issues.push({
          nodeId: node.id,
          nodeTitle: titleOf(node.id),
          message: '知识库节点检索问题不能为空',
        });
      }
    }
    if (node.type === 'plugin' && !String(node.data?.plugin_id ?? '').trim()) {
      issues.push({
        nodeId: node.id,
        nodeTitle: titleOf(node.id),
        message: '插件节点未选择插件',
      });
    }
    // 变量节点：名字/key 必须是合法标识符且不重复（对齐后端 node_variable.go 的校验）
    if (node.type === 'variable-assign') {
      const items = assignItemsOf(node);
      if (items.length === 0) {
        issues.push({
          nodeId: node.id,
          nodeTitle: titleOf(node.id),
          message: '变量赋值节点至少要有一条赋值',
        });
      }
      const seen = new Set<string>();
      for (const item of items) {
        const nameErr = variableNameError(item.name);
        if (nameErr) {
          issues.push({
            nodeId: node.id,
            nodeTitle: titleOf(node.id),
            message: `变量名「${item.name}」不合法：${nameErr}`,
          });
        }
        if (seen.has(item.name)) {
          issues.push({
            nodeId: node.id,
            nodeTitle: titleOf(node.id),
            message: `变量名「${item.name}」重复`,
          });
        }
        seen.add(item.name);
      }
    }
    if (node.type === 'variable-agg') {
      const groups = aggGroupsOf(node);
      if (groups.length === 0) {
        issues.push({
          nodeId: node.id,
          nodeTitle: titleOf(node.id),
          message: '变量聚合节点至少要有一组',
        });
      }
      const seen = new Set<string>();
      for (const group of groups) {
        const keyErr = variableNameError(group.key);
        if (keyErr) {
          issues.push({
            nodeId: node.id,
            nodeTitle: titleOf(node.id),
            message: `聚合输出名「${group.key}」不合法：${keyErr}`,
          });
        }
        if (seen.has(group.key)) {
          issues.push({
            nodeId: node.id,
            nodeTitle: titleOf(node.id),
            message: `聚合输出名「${group.key}」重复`,
          });
        }
        seen.add(group.key);
        if (group.values.length === 0) {
          issues.push({
            nodeId: node.id,
            nodeTitle: titleOf(node.id),
            message: `聚合组「${group.key}」至少要有一个候选值`,
          });
        }
      }
    }
    // 变量引用：模板里的每个 {{x}} 都必须能由可达上游解析（契约 §3）
    const textFields: { label: string; value: unknown }[] = [];
    if (node.type === 'llm') {
      textFields.push({ label: '提示词', value: node.data?.prompt });
      textFields.push({ label: '系统提示词', value: node.data?.system_prompt });
    } else if (node.type === 'knowledge') {
      textFields.push({ label: '检索问题', value: node.data?.query });
    } else if (node.type === 'plugin') {
      textFields.push({ label: '调用参数', value: node.data?.params });
    } else if (node.type === 'variable-assign') {
      for (const item of assignItemsOf(node)) {
        textFields.push({ label: `赋值 ${item.name}`, value: item.value });
      }
    } else if (node.type === 'variable-agg') {
      for (const group of aggGroupsOf(node)) {
        textFields.push({
          label: `聚合 ${group.key}`,
          value: group.values.join(' '),
        });
      }
    }
    for (const field of textFields) {
      for (const token of unresolvedVarsOf(node, field.value, graph)) {
        issues.push({
          nodeId: node.id,
          nodeTitle: titleOf(node.id),
          message: `${field.label}引用的变量 {{${token}}} 不在上游可引用范围内`,
        });
      }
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
