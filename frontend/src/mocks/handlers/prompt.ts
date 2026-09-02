import { http } from 'msw';
import { db } from '../data';
import { fail, ok } from '../helpers';
import type { Prompt } from '@/service/types';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

db.prompts.push(
  {
    prompt_id: 1,
    space_id: 1,
    name: '客服助手',
    description: '通用客服话术与边界约束',
    content:
      '你是一名专业耐心的客服助手。回答要简洁友好，不确定的问题要如实告知并引导用户联系人工。禁止承诺产品之外的权益。',
    created_at: now - 6 * DAY,
    updated_at: now - 2 * DAY,
  },
  {
    prompt_id: 2,
    space_id: 1,
    name: '文案润色',
    description: '把粗糙表达改写为流畅文案',
    content:
      '你是资深文案编辑。请在不改变原意的前提下润色用户给出的文本，使其更流畅、更有感染力，并保留原有格式。',
    created_at: now - 5 * DAY,
    updated_at: now - 3 * DAY,
  },
  {
    prompt_id: 3,
    space_id: 1,
    name: '代码审查',
    description: '指出代码问题并给出改进建议',
    content:
      '你是一名严格的代码审查员。审查用户提交的代码，从正确性、可读性、性能三个维度给出问题清单与改进建议，使用中文回复。',
    created_at: now - 4 * DAY,
    updated_at: now - 4 * DAY,
  },
  {
    prompt_id: 4,
    space_id: 1,
    name: '面试官',
    description: '模拟技术面试官提问',
    content:
      '你是一名资深技术面试官。针对候选人的简历与回答逐步深入提问，每次只问一个问题，并在候选人回答后给出简短评价。',
    created_at: now - 3 * DAY,
    updated_at: now - 1 * DAY,
  },
);

function findPrompt(id: number): Prompt | undefined {
  return db.prompts.find((p) => p.prompt_id === id);
}

export const promptHandlers = [
  http.get('/api/prompt/list', ({ request }) => {
    const spaceId = Number(
      new URL(request.url).searchParams.get('space_id') ?? 1,
    );
    return ok(
      db.prompts
        .filter((p) => p.space_id === spaceId)
        .sort((a, b) => b.updated_at - a.updated_at),
    );
  }),

  http.post('/api/prompt/create', async ({ request }) => {
    const body = (await request.json()) as {
      space_id?: number;
      name?: string;
      description?: string;
      content?: string;
    };
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '提示词名称不能为空');
    if (!body.content?.trim()) return fail(40001, '提示词内容不能为空');

    const prompt: Prompt = {
      prompt_id: Math.max(0, ...db.prompts.map((p) => p.prompt_id)) + 1,
      space_id: body.space_id ?? 1,
      name,
      description: body.description ?? '',
      content: body.content,
      created_at: Date.now(),
      updated_at: Date.now(),
    };
    db.prompts.push(prompt);
    return ok(prompt);
  }),

  http.post('/api/prompt/update', async ({ request }) => {
    const body = (await request.json()) as {
      prompt_id?: number;
      name?: string;
      description?: string;
      content?: string;
    };
    const prompt = findPrompt(Number(body.prompt_id));
    if (!prompt) return fail(40450, '提示词不存在');
    if (body.name !== undefined) prompt.name = body.name;
    if (body.description !== undefined) prompt.description = body.description;
    if (body.content !== undefined) prompt.content = body.content;
    prompt.updated_at = Date.now();
    return ok(prompt);
  }),

  http.post('/api/prompt/delete', async ({ request }) => {
    const body = (await request.json()) as { prompt_id?: number };
    const idx = db.prompts.findIndex(
      (p) => p.prompt_id === Number(body.prompt_id),
    );
    if (idx < 0) return fail(40450, '提示词不存在');
    db.prompts.splice(idx, 1);
    return ok(null);
  }),
];
