import { http } from 'msw';
import { db } from '../data';
import { fail, ok } from '../helpers';
import type {
  WorkflowDraftInfo,
  WorkflowMeta,
  WorkflowVersionInfo,
} from '@/service/workflow';
import type { WorkflowGraphJSON } from '@/service/types';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

/**
 * 种子工作流（M1a 契约）：meta 与画布分离 ——
 * 画布是整张图一个 JSON 文本（draft.schema_json），版本冗余整份画布。
 */
const weatherGraph: WorkflowGraphJSON = {
  nodes: [
    {
      id: 'start_0',
      type: 'start',
      position: { x: 100, y: 200 },
      data: {
        title: '开始',
        inputs: [{ name: 'city', required: true }],
      },
    },
    {
      id: 'llm_0',
      type: 'llm',
      position: { x: 560, y: 180 },
      data: {
        title: '天气分析',
        model_id: 'doubao-pro-32k',
        prompt: '根据用户提供的城市 {{city}}，给出今天的天气与穿衣建议。',
        temperature: 0.4,
      },
    },
    {
      id: 'end_0',
      type: 'end',
      position: { x: 1020, y: 200 },
      data: {
        title: '结束',
        outputs: 'answer',
      },
    },
  ],
  edges: [
    { sourceNodeID: 'start_0', targetNodeID: 'llm_0' },
    { sourceNodeID: 'llm_0', targetNodeID: 'end_0' },
  ],
};

const reportGraph: WorkflowGraphJSON = {
  nodes: [
    {
      id: 'start_0',
      type: 'start',
      position: { x: 100, y: 200 },
      data: {
        title: '开始',
        inputs: [{ name: 'work_notes', required: true }],
      },
    },
    {
      id: 'code_0',
      type: 'code',
      position: { x: 520, y: 160 },
      data: {
        title: '清洗文本',
        language: 'javascript',
        code: 'export function main({ work_notes }) {\n  return { lines: work_notes.split("\\n") };\n}',
      },
    },
    {
      id: 'condition_0',
      type: 'condition',
      position: { x: 940, y: 180 },
      data: {
        title: '是否有足够内容',
        expression: 'lines.length >= 3',
      },
    },
    {
      id: 'llm_0',
      type: 'llm',
      position: { x: 1360, y: 140 },
      data: {
        title: '生成本周完成',
        model_id: 'gpt-4o-mini',
        prompt: '把工作记录整理成「本周完成」清单。',
        temperature: 0.5,
      },
    },
    {
      id: 'end_0',
      type: 'end',
      position: { x: 1780, y: 180 },
      data: { title: '结束', outputs: 'report' },
    },
  ],
  edges: [
    { sourceNodeID: 'start_0', targetNodeID: 'code_0' },
    { sourceNodeID: 'code_0', targetNodeID: 'condition_0' },
    { sourceNodeID: 'condition_0', targetNodeID: 'llm_0' },
    { sourceNodeID: 'llm_0', targetNodeID: 'end_0' },
  ],
};

const blankGraph = (): WorkflowGraphJSON => ({
  nodes: [
    {
      id: 'start_0',
      type: 'start',
      position: { x: 120, y: 220 },
      data: { title: '开始', inputs: [] },
    },
    {
      id: 'end_0',
      type: 'end',
      position: { x: 680, y: 220 },
      data: { title: '结束', outputs: [] },
    },
  ],
  edges: [],
});

const weatherMeta: WorkflowMeta = {
  id: '1',
  space_id: '1',
  creator_id: '1',
  name: '天气查询工作流',
  description: '城市 → 天气分析 → 建议',
  latest_version: 'v1',
  created_at: now - 6 * DAY,
  updated_at: now - 3 * 60 * 60 * 1000,
};

const reportMeta: WorkflowMeta = {
  id: '2',
  space_id: '1',
  creator_id: '1',
  name: '周报生成工作流',
  description: '工作记录 → 清洗 → 校验 → 生成周报',
  latest_version: '',
  created_at: now - 4 * DAY,
  updated_at: now - 1 * DAY,
};

db.workflows.push(weatherMeta, reportMeta);

/** 草稿工作区与快照：mock 里按 workflow_id 存，不进 db（develop 全局搜索不需要它们） */
const drafts = new Map<string, WorkflowDraftInfo>([
  [
    '1',
    {
      workflow_id: '1',
      commit_id: 'c-2',
      schema_json: JSON.stringify(weatherGraph),
      created_at: weatherMeta.created_at,
      updated_at: weatherMeta.updated_at,
    },
  ],
  [
    '2',
    {
      workflow_id: '2',
      commit_id: 'c-1',
      schema_json: JSON.stringify(reportGraph),
      created_at: reportMeta.created_at,
      updated_at: reportMeta.updated_at,
    },
  ],
]);

const versions: WorkflowVersionInfo[] = [
  {
    id: '1',
    workflow_id: '1',
    version: 'v1',
    commit_id: 'c-2',
    description: '首次发布',
    creator_id: '1',
    created_at: now - 3 * 60 * 60 * 1000,
    schema_json: JSON.stringify(weatherGraph),
  },
];

let commitSeq = 100;

function metaOf(id: string): WorkflowMeta | undefined {
  return db.workflows.find((w) => w.id === id);
}

/** mock 的执行记录（试运行/详情共享；真后端落在 workflow_execution 表里） */
const executions = new Map<
  string,
  {
    execution: Record<string, unknown>;
    /** 节点的最终状态；detail 按时间比例揭示，模拟异步执行 */
    nodes: Record<string, unknown>[];
    /** 模拟"后台执行完成"的时刻（ms） */
    finishAt: number;
    /** 终态：1 success / 2 failed */
    finalStatus: number;
    /** 终态的执行输出 JSON 文本 */
    finalOutput: string;
  }
>();

export const workflowHandlers = [
  http.get('/api/workflow/list', ({ request }) => {
    const spaceId = new URL(request.url).searchParams.get('space_id') ?? '1';
    const items = db.workflows
      .filter((w) => w.space_id === spaceId)
      .sort((a, b) => b.updated_at - a.updated_at);
    return ok({ items, total: items.length });
  }),

  http.get('/api/workflow/get', ({ request }) => {
    const id = new URL(request.url).searchParams.get('workflow_id') ?? '';
    const meta = metaOf(id);
    const draft = drafts.get(id);
    if (!meta || !draft) return fail(40410, '工作流不存在');
    return ok({ meta, draft });
  }),

  http.post('/api/workflow/create', async ({ request }) => {
    const body = (await request.json()) as {
      space_id?: string;
      name?: string;
      description?: string;
    };
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '工作流名称不能为空');

    const ts = Date.now();
    const id = String(
      Math.max(0, ...db.workflows.map((w) => Number(w.id))) + 1,
    );
    const meta: WorkflowMeta = {
      id,
      space_id: body.space_id ?? '1',
      creator_id: '1',
      name,
      description: body.description ?? '',
      latest_version: '',
      created_at: ts,
      updated_at: ts,
    };
    db.workflows.push(meta);
    drafts.set(id, {
      workflow_id: id,
      commit_id: `c-${commitSeq++}`,
      schema_json: JSON.stringify(blankGraph()),
      created_at: ts,
      updated_at: ts,
    });
    return ok(meta);
  }),

  http.post('/api/workflow/draft/save', async ({ request }) => {
    const body = (await request.json()) as {
      workflow_id?: string;
      schema_json?: string;
      base_commit_id?: string;
    };
    const draft = drafts.get(body.workflow_id ?? '');
    if (!draft) return fail(40410, '工作流不存在');
    // 乐观锁：与当前 commit 不一致视为冲突（mock 里同款语义）
    if (body.base_commit_id && body.base_commit_id !== draft.commit_id) {
      return fail(40901, '画布已被其他会话修改，请刷新后重试');
    }
    draft.schema_json = body.schema_json ?? draft.schema_json;
    draft.commit_id = `c-${commitSeq++}`;
    draft.updated_at = Date.now();
    const meta = metaOf(draft.workflow_id);
    if (meta) meta.updated_at = draft.updated_at;
    return ok({ commit_id: draft.commit_id });
  }),

  http.post('/api/workflow/publish', async ({ request }) => {
    const body = (await request.json()) as {
      workflow_id?: string;
      description?: string;
    };
    const id = body.workflow_id ?? '';
    const meta = metaOf(id);
    const draft = drafts.get(id);
    if (!meta || !draft) return fail(40410, '工作流不存在');

    const no = versions.filter((v) => v.workflow_id === id).length + 1;
    const version: WorkflowVersionInfo = {
      id: String(versions.length + 1),
      workflow_id: id,
      version: `v${no}`,
      commit_id: draft.commit_id,
      description: body.description ?? '',
      creator_id: meta.creator_id,
      created_at: Date.now(),
      schema_json: draft.schema_json,
    };
    versions.push(version);
    meta.latest_version = version.version;
    meta.updated_at = version.created_at;
    return ok({ version, commit_id: version.commit_id });
  }),

  http.get('/api/workflow/version/list', ({ request }) => {
    const id = new URL(request.url).searchParams.get('workflow_id') ?? '';
    return ok(
      versions
        .filter((v) => v.workflow_id === id)
        .sort((a, b) => b.created_at - a.created_at),
    );
  }),

  http.post('/api/workflow/delete', async ({ request }) => {
    const body = (await request.json()) as { workflow_id?: string };
    const idx = db.workflows.findIndex((w) => w.id === body.workflow_id);
    if (idx < 0) return fail(40410, '工作流不存在');
    db.workflows.splice(idx, 1);
    drafts.delete(body.workflow_id ?? '');
    return ok(null);
  }),

  // M2 试运行（mock）：解析混合 schema 的 executor 根（nodes[].config / edges[].source/target），
  // 从 start 开始 BFS 模拟拓扑执行 —— echo 回放 config.value，condition 按第一条命中的规则选边，
  // 不可达节点标 skipped(3)；与真后端同款：状态 0-3、output_json = end 节点的 merged。
  http.post('/api/workflow/run', async ({ request }) => {
    const body = (await request.json()) as {
      workflow_id?: string;
      commit_id?: string;
      input_json?: string;
    };
    const draft = drafts.get(body.workflow_id ?? '');
    if (!draft) return fail(40410, '工作流不存在');
    if (body.commit_id && body.commit_id !== draft.commit_id) {
      return fail(40902, '快照不存在：commit 已过期，请重新保存后再试运行');
    }
    const inputObj = JSON.parse(body.input_json || '{}') as Record<
      string,
      unknown
    >;
    const canvas = JSON.parse(draft.schema_json) as {
      nodes?: { id: string; type: string; config?: Record<string, unknown> }[];
      edges?: { source: string; target: string }[];
    };
    const nodes = canvas.nodes ?? [];
    const edges = canvas.edges ?? [];
    const starts = nodes.filter((n) => n.type === 'start');
    if (nodes.length === 0) return fail(40010, 'canvas has no nodes');
    if (starts.length !== 1)
      return fail(40010, 'canvas must have exactly one start node');

    const outOf = new Map<string, string[]>();
    for (const e of edges) {
      outOf.set(e.source, [...(outOf.get(e.source) ?? []), e.target]);
    }

    // BFS 模拟：echo 直接过；condition 取第一条命中分支（eq 比较否则字符串化），全不中走 else
    const outputById = new Map<string, unknown>();
    const statusById = new Map<string, number>();
    const seqById = new Map<string, number>();
    const queue: string[] = [starts[0].id];
    const visited = new Set<string>();
    let seq = 0;
    const evalRule = (rule: {
      left?: string;
      op?: string;
      right?: string;
    }): boolean => {
      const resolve = (path?: string): unknown => {
        if (!path) return undefined;
        if (path.startsWith('input.')) return inputObj[path.slice(6)];
        if (path.startsWith('nodes.')) {
          const rest = path.slice(6);
          const dot = rest.indexOf('.');
          const nid = dot < 0 ? rest : rest.slice(0, dot);
          const own = outputById.get(nid) as
            Record<string, unknown> | undefined;
          return dot < 0 ? own : own?.[rest.slice(dot + 1)];
        }
        return path;
      };
      const left = resolve(rule.left);
      const op = (rule.op ?? 'eq').toLowerCase();
      if (op === 'exists') return left !== undefined;
      if (op === 'empty')
        return left === undefined || left === null || left === '';
      const right = resolve(rule.right);
      if (op === 'eq') return String(left) === String(right);
      if (op === 'ne') return String(left) !== String(right);
      const l = Number(left);
      const r = Number(right);
      if (Number.isNaN(l) || Number.isNaN(r)) return false;
      if (op === 'gt') return l > r;
      if (op === 'gte') return l >= r;
      if (op === 'lt') return l < r;
      return l <= r;
    };

    while (queue.length > 0) {
      const id = queue.shift() as string;
      if (visited.has(id)) continue;
      visited.add(id);
      const node = nodes.find((n) => n.id === id);
      if (!node) continue;
      seqById.set(id, seq++);
      const status = 1;
      let output: Record<string, unknown>;
      if (node.type === 'start') {
        output = { input: inputObj };
      } else if (node.type === 'echo') {
        output = { value: node.config?.value ?? null, input: inputObj };
      } else if (node.type === 'condition') {
        const branches =
          (node.config?.branches as {
            target: string;
            group?: string;
            conditions: { left?: string; op?: string; right?: string }[];
          }[]) ?? [];
        const covered = new Set(branches.map((b) => b.target));
        const elseTarget = (outOf.get(id) ?? []).find((t) => !covered.has(t));
        const hit = branches.find((b) =>
          (b.conditions ?? []).some((rule) => evalRule(rule)),
        );
        const chosen = hit?.target ?? elseTarget;
        output = { branch: chosen ?? null };
        if (chosen) queue.unshift(chosen);
      } else if (node.type === 'end') {
        output = { nodes: Object.fromEntries(outputById) };
      } else {
        output = {};
      }
      outputById.set(id, output);
      statusById.set(id, status);
      // 下游入队（模拟顺序执行）
      for (const t of outOf.get(id) ?? []) queue.push(t);
    }
    // 未被访问到的节点 = skipped
    for (const n of nodes) {
      if (!visited.has(n.id)) {
        seqById.set(n.id, seq++);
        statusById.set(n.id, 3);
        outputById.set(n.id, {});
      }
    }

    const executionId = `${Date.now()}`;
    const now = Date.now();
    const nodeRuns = nodes.map((n, i) => ({
      id: `${executionId}-${i}`,
      execution_id: executionId,
      node_id: n.id,
      node_type: n.type,
      seq: seqById.get(n.id) ?? i,
      status: statusById.get(n.id) ?? 3,
      input_json: JSON.stringify({ input: inputObj }),
      output_json: JSON.stringify(outputById.get(n.id) ?? {}),
      // M4 时间线要显示的 usage：llm 节点给一条像样的假数（42·0.15 + 18·0.6 ≈ 17 micro-USD）
      prompt_tokens: n.type === 'llm' ? 42 : 0,
      completion_tokens: n.type === 'llm' ? 18 : 0,
      cost: n.type === 'llm' ? 17 : 0,
      creator_id: '0',
      started_at: now,
      finished_at: now + 10,
    }));
    // M4：真后端异步执行（立即返回 running），mock 用 finishAt 模拟后台跑完
    const finalOutput = JSON.stringify(outputById.get('end') ?? {});
    const finalStatus = nodeRuns.some((n) => n.status === 2) ? 2 : 1;
    const finishAt = now + 700;
    const execution = {
      id: executionId,
      workflow_id: body.workflow_id ?? '',
      commit_id: draft.commit_id,
      kind: 1,
      status: 0, // running
      input_json: JSON.stringify(inputObj),
      output_json: '',
      creator_id: '0',
      started_at: now,
      finished_at: 0,
    };
    executions.set(executionId, {
      execution,
      nodes: nodeRuns,
      finishAt,
      finalStatus,
      finalOutput,
    });
    return ok({
      execution,
      output_json: execution.output_json,
      node_total: nodes.length,
      node_skipped: nodeRuns.filter((n) => n.status === 3).length,
    });
  }),

  http.get('/api/workflow/execution/detail', ({ request }) => {
    const execution_id =
      new URL(request.url).searchParams.get('execution_id') ?? '';
    const record = executions.get(execution_id);
    if (!record) return fail(40411, '执行记录不存在');
    // 按时间比例揭示节点状态：模拟后台执行，让前端轮询能看到进度
    const now = Date.now();
    const finished = now >= record.finishAt;
    const nodes = [...record.nodes].sort(
      (a, b) => Number(a.seq) - Number(b.seq),
    );
    const startedAt = Number(record.execution.started_at);
    const window = Math.max(record.finishAt - startedAt, 1);
    const reveal = finished
      ? nodes.length
      : Math.min(
          nodes.length,
          Math.floor((nodes.length * (now - startedAt)) / window),
        );
    return ok({
      execution: finished
        ? {
            ...record.execution,
            status: record.finalStatus,
            output_json: record.finalOutput,
            finished_at: record.finishAt,
          }
        : record.execution,
      nodes: nodes.map((n, i) =>
        i < reveal ? n : { ...n, status: 0, finished_at: 0, output_json: '{}' },
      ),
    });
  }),

  http.get('/api/workflow/execution/spans', ({ request }) => {
    const execution_id =
      new URL(request.url).searchParams.get('execution_id') ?? '';
    const record = executions.get(execution_id);
    if (!record) return fail(40411, '执行记录不存在');
    const spans = [...record.nodes]
      .sort((a, b) => Number(a.seq) - Number(b.seq))
      .map((n, i) => ({
        id: `${execution_id}-s${i}`,
        node_id: n.node_id,
        span_type: 'node',
        name: n.node_id,
        status: n.status === 2 ? 'error' : n.status === 3 ? 'degraded' : 'ok',
        start_at: n.started_at,
        end_at: n.finished_at,
        duration_ms: Math.max(Number(n.finished_at) - Number(n.started_at), 0),
        prompt_tokens: n.prompt_tokens ?? 0,
        completion_tokens: n.completion_tokens ?? 0,
        meta: JSON.stringify({ node_type: n.node_type, seq: n.seq }),
      }));
    return ok({ execution_id, spans });
  }),
];
