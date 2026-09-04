import { http } from 'msw';
import { db } from '../data';
import { fail, ok } from '../helpers';
import type {
  Workflow,
  WorkflowGraphJSON,
  WorkflowPublishRecord,
} from '@/service/types';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

/**
 * 种子工作流：FlowGram 自由布局文档 JSON。
 * nodes[].data 即节点表单值（title/model/prompt 等）。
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
        outputs: [{ name: 'answer' }],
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
      data: { title: '结束', outputs: [{ name: 'report' }] },
    },
  ],
  edges: [
    { sourceNodeID: 'start_0', targetNodeID: 'code_0' },
    { sourceNodeID: 'code_0', targetNodeID: 'condition_0' },
    { sourceNodeID: 'condition_0', targetNodeID: 'llm_0' },
    { sourceNodeID: 'llm_0', targetNodeID: 'end_0' },
  ],
};

db.workflows.push(
  {
    workflow_id: 1,
    space_id: 1,
    name: '天气查询工作流',
    description: '城市 → 天气分析 → 建议',
    status: 'published',
    graph: weatherGraph,
    created_at: now - 6 * DAY,
    updated_at: now - 3 * 60 * 60 * 1000,
  },
  {
    workflow_id: 2,
    space_id: 1,
    name: '周报生成工作流',
    description: '工作记录 → 清洗 → 校验 → 生成周报',
    status: 'draft',
    graph: reportGraph,
    created_at: now - 4 * DAY,
    updated_at: now - 1 * DAY,
  },
);

const publishRecords: WorkflowPublishRecord[] = [
  {
    record_id: 1,
    workflow_id: 1,
    version: 'v1.0',
    operator: '小雨',
    remark: '首次发布',
    published_at: now - 3 * 60 * 60 * 1000,
  },
];

function findWorkflow(id: number): Workflow | undefined {
  return db.workflows.find((w) => w.workflow_id === id);
}

export const workflowHandlers = [
  http.get('/api/workflow/list', ({ request }) => {
    const spaceId = Number(
      new URL(request.url).searchParams.get('space_id') ?? 1,
    );
    const list = db.workflows
      .filter((w) => w.space_id === spaceId)
      .sort((a, b) => b.updated_at - a.updated_at);
    return ok(list);
  }),

  http.get('/api/workflow/detail', ({ request }) => {
    const id = Number(new URL(request.url).searchParams.get('workflow_id'));
    const wf = findWorkflow(id);
    if (!wf) return fail(40410, '工作流不存在');
    return ok(wf);
  }),

  http.post('/api/workflow/create', async ({ request }) => {
    const body = (await request.json()) as {
      space_id?: number;
      name?: string;
      description?: string;
    };
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '工作流名称不能为空');

    const ts = Date.now();
    const wf: Workflow = {
      workflow_id: Math.max(0, ...db.workflows.map((w) => w.workflow_id)) + 1,
      space_id: body.space_id ?? 1,
      name,
      description: body.description ?? '',
      status: 'draft',
      graph: {
        nodes: [
          {
            id: `start_${ts.toString(36)}`,
            type: 'start',
            position: { x: 120, y: 220 },
            data: { title: '开始', inputs: [] },
          },
          {
            id: `end_${ts.toString(36)}`,
            type: 'end',
            position: { x: 680, y: 220 },
            data: { title: '结束', outputs: [] },
          },
        ],
        edges: [],
      },
      created_at: ts,
      updated_at: ts,
    };
    db.workflows.push(wf);
    return ok(wf);
  }),

  http.post('/api/workflow/update', async ({ request }) => {
    const body = (await request.json()) as {
      workflow_id?: number;
      name?: string;
      description?: string;
      graph?: WorkflowGraphJSON;
    };
    const wf = findWorkflow(Number(body.workflow_id));
    if (!wf) return fail(40410, '工作流不存在');

    if (body.name !== undefined) wf.name = body.name;
    if (body.description !== undefined) wf.description = body.description;
    if (body.graph) wf.graph = body.graph;
    wf.updated_at = Date.now();
    return ok(wf);
  }),

  http.post('/api/workflow/publish', async ({ request }) => {
    const body = (await request.json()) as { workflow_id?: number };
    const wf = findWorkflow(Number(body.workflow_id));
    if (!wf) return fail(40410, '工作流不存在');
    wf.status = 'published';
    wf.updated_at = Date.now();
    publishRecords.push({
      record_id: publishRecords.length + 1,
      workflow_id: wf.workflow_id,
      version: `v1.${publishRecords.length}`,
      operator: '小雨',
      remark: '画布发布',
      published_at: Date.now(),
    });
    return ok(wf);
  }),

  http.get('/api/workflow/publish-history', ({ request }) => {
    const id = Number(new URL(request.url).searchParams.get('workflow_id'));
    return ok(
      publishRecords
        .filter((r) => r.workflow_id === id)
        .sort((a, b) => b.published_at - a.published_at),
    );
  }),

  http.post('/api/workflow/delete', async ({ request }) => {
    const body = (await request.json()) as { workflow_id?: number };
    const idx = db.workflows.findIndex(
      (w) => w.workflow_id === Number(body.workflow_id),
    );
    if (idx < 0) return fail(40410, '工作流不存在');
    db.workflows.splice(idx, 1);
    return ok(null);
  }),
];
