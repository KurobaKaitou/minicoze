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

  // M2 试运行（mock）：按画布节点生成确定性执行结果（节点 seq = 下标，end 节点标 skipped 外全 ok）
  http.post('/api/workflow/run', async ({ request }) => {
    const body = (await request.json()) as {
      workflow_id?: string;
      input_json?: string;
    };
    const draft = drafts.get(body.workflow_id ?? '');
    if (!draft) return fail(40410, '工作流不存在');
    const graph = JSON.parse(draft.schema_json) as {
      nodes: { id: string; type: string }[];
    };
    const node_runs = graph.nodes.map((n, i) => ({
      id: `${Date.now()}-${i}`,
      execution_id: `${Date.now()}`,
      node_id: n.id,
      node_type: n.type,
      seq: i,
      status: 2,
      input_json: body.input_json ?? '{}',
      output_json: JSON.stringify({ node: n.id }),
      started_at: Date.now(),
      finished_at: Date.now() + 10,
    }));
    return ok({
      execution: {
        id: `${Date.now()}`,
        workflow_id: body.workflow_id ?? '',
        commit_id: draft.commit_id,
        kind: 1,
        status: 2,
        input_json: body.input_json ?? '{}',
        output_json: JSON.stringify({ output: 'mock output' }),
        creator_id: '0',
        started_at: Date.now(),
        finished_at: Date.now() + 10,
      },
      output_json: JSON.stringify({ output: 'mock output' }),
      node_total: graph.nodes.length,
      node_skipped: node_runs.filter((n) => n.status !== 2).length,
    });
  }),

  http.get('/api/workflow/execution/detail', ({ request }) => {
    const url = new URL(request.url);
    const execution_id = url.searchParams.get('execution_id') ?? '';
    return ok({
      execution: {
        id: execution_id,
        workflow_id: '0',
        commit_id: '0',
        kind: 1,
        status: 2,
        input_json: '{}',
        output_json: JSON.stringify({ output: 'mock output' }),
        creator_id: '0',
        started_at: Date.now(),
        finished_at: Date.now() + 10,
      },
      nodes: [],
    });
  }),
];
