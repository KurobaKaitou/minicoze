import { http } from 'msw';
import { db } from '../data';
import { fail, ok } from '../helpers';
import type { App, PatToken } from '@/service/types';
import type { SearchItem } from '@/service/develop';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

// ---------- 应用种子 ----------
db.apps.push({
  app_id: 1,
  space_id: 1,
  name: '智能周报助手',
  description: '以周报生成工作流为核心的业务应用',
  workflow_ids: [2],
  status: 'draft',
  created_at: now - 2 * DAY,
  updated_at: now - 1 * DAY,
});

// ---------- PAT 种子 ----------
db.patTokens.push({
  token_id: 1,
  name: '本地开发',
  token: 'pat_7f3k9d2m',
  created_at: now - 3 * DAY,
  last_used_at: now - 6 * 60 * 60 * 1000,
});

// ---------- 模板种子 ----------
db.templates.push(
  {
    template_id: 1,
    name: '智能客服',
    description: '常见问题应答、话术友好、可挂载知识库',
    emoji: '💬',
    category: '客服',
    config: {
      prompt:
        '你是一名专业耐心的客服助手。回答简洁友好，不确定的问题如实告知并引导联系人工。',
      model_id: 'gpt-4o-mini',
      temperature: 0.5,
      opening_statement: '你好，我是智能客服，有什么可以帮你？',
      suggested_questions: ['退货流程是什么？'],
    },
  },
  {
    template_id: 2,
    name: '中英互译',
    description: '中文英文互译，保留格式与语气',
    emoji: '🌐',
    category: '翻译',
    config: {
      prompt:
        '你是专业翻译。用户输入中文时翻译成英文，输入英文时翻译成中文，保留原有格式。',
      model_id: 'gpt-4o-mini',
      temperature: 0.3,
      opening_statement: '把文本发给我，我来帮你中英互译 🌐',
    },
  },
  {
    template_id: 3,
    name: '技术面试官',
    description: '模拟面试提问并给出评价',
    emoji: '🎯',
    category: '教育',
    config: {
      prompt:
        '你是资深技术面试官，逐步深入提问，每次只问一个问题，并在回答后给出简短评价。',
      model_id: 'gpt-4o',
      temperature: 0.7,
      opening_statement: '准备好面试了吗？告诉我目标岗位，我们开始 🎯',
    },
  },
  {
    template_id: 4,
    name: '天气助手',
    description: '查询城市天气并给出出行建议',
    emoji: '🌤️',
    category: '生活',
    config: {
      prompt: '你是天气小助手，回答天气问题并给出穿衣/出行建议。',
      model_id: 'doubao-pro-32k',
      temperature: 0.5,
      plugin_ids: [2],
      opening_statement: '你好！告诉我你想查询哪个城市的天气吧 🌤️',
    },
  },
);

function searchAll(keyword: string): SearchItem[] {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return [];
  const match = (text: string) => text.toLowerCase().includes(kw);
  const items: SearchItem[] = [];
  for (const b of db.bots) {
    if (match(b.name) || match(b.description)) {
      items.push({
        type: 'bot',
        id: b.bot_id,
        name: b.name,
        description: b.description,
        path: `/bot/${b.bot_id}`,
      });
    }
  }
  for (const w of db.workflows) {
    if (match(w.name) || match(w.description)) {
      items.push({
        type: 'workflow',
        id: w.workflow_id,
        name: w.name,
        description: w.description,
        path: `/workflow/${w.workflow_id}`,
      });
    }
  }
  for (const k of db.knowledges) {
    if (match(k.name) || match(k.description)) {
      items.push({
        type: 'knowledge',
        id: k.knowledge_id,
        name: k.name,
        description: k.description,
        path: `/knowledge/${k.knowledge_id}`,
      });
    }
  }
  for (const p of db.plugins) {
    if (match(p.name) || match(p.description)) {
      items.push({
        type: 'plugin',
        id: p.plugin_id,
        name: p.name,
        description: p.description,
        path: '/library',
      });
    }
  }
  for (const p of db.prompts) {
    if (match(p.name) || match(p.description)) {
      items.push({
        type: 'prompt',
        id: p.prompt_id,
        name: p.name,
        description: p.description,
        path: '/library',
      });
    }
  }
  return items;
}

export const developHandlers = [
  http.get('/api/app/list', ({ request }) => {
    const spaceId = Number(
      new URL(request.url).searchParams.get('space_id') ?? 1,
    );
    return ok(
      db.apps
        .filter((a) => a.space_id === spaceId)
        .sort((a, b) => b.updated_at - a.updated_at),
    );
  }),

  http.post('/api/app/create', async ({ request }) => {
    const body = (await request.json()) as {
      space_id?: number;
      name?: string;
      description?: string;
      workflow_ids?: number[];
    };
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '应用名称不能为空');
    const app: App = {
      app_id: Math.max(0, ...db.apps.map((a) => a.app_id)) + 1,
      space_id: body.space_id ?? 1,
      name,
      description: body.description ?? '',
      workflow_ids: body.workflow_ids ?? [],
      status: 'draft',
      created_at: Date.now(),
      updated_at: Date.now(),
    };
    db.apps.push(app);
    return ok(app);
  }),

  http.post('/api/app/publish', async ({ request }) => {
    const body = (await request.json()) as { app_id?: number };
    const app = db.apps.find((a) => a.app_id === Number(body.app_id));
    if (!app) return fail(40460, '应用不存在');
    app.status = 'published';
    app.updated_at = Date.now();
    return ok(app);
  }),

  http.post('/api/app/delete', async ({ request }) => {
    const body = (await request.json()) as { app_id?: number };
    const idx = db.apps.findIndex((a) => a.app_id === Number(body.app_id));
    if (idx < 0) return fail(40460, '应用不存在');
    db.apps.splice(idx, 1);
    return ok(null);
  }),

  // ---------- PAT ----------
  http.get('/api/develop/token/list', () => ok(db.patTokens)),

  http.post('/api/develop/token/create', async ({ request }) => {
    const body = (await request.json()) as { name?: string };
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '令牌名称不能为空');
    const token: PatToken = {
      token_id: Math.max(0, ...db.patTokens.map((t) => t.token_id)) + 1,
      name,
      token: `pat_${Math.random().toString(36).slice(2, 12)}`,
      created_at: Date.now(),
      last_used_at: null,
    };
    db.patTokens.push(token);
    return ok(token);
  }),

  http.post('/api/develop/token/delete', async ({ request }) => {
    const body = (await request.json()) as { token_id?: number };
    const idx = db.patTokens.findIndex(
      (t) => t.token_id === Number(body.token_id),
    );
    if (idx < 0) return fail(40470, '令牌不存在');
    db.patTokens.splice(idx, 1);
    return ok(null);
  }),

  // ---------- 模板 ----------
  http.get('/api/template/list', () => ok(db.templates)),

  http.post('/api/template/use', async ({ request }) => {
    const body = (await request.json()) as {
      template_id?: number;
      space_id?: number;
    };
    const tpl = db.templates.find(
      (t) => t.template_id === Number(body.template_id),
    );
    if (!tpl) return fail(40480, '模板不存在');

    const ts = Date.now();
    const bot = {
      bot_id: Math.max(0, ...db.bots.map((b) => b.bot_id)) + 1,
      space_id: body.space_id ?? 1,
      name: tpl.name,
      description: tpl.description,
      emoji: tpl.emoji,
      status: 'draft' as const,
      config: {
        prompt: '',
        model_id: '',
        temperature: 0.7,
        top_p: 0.9,
        context_rounds: 10,
        max_tokens: 2048,
        plugin_ids: [],
        workflow_ids: [],
        knowledge_ids: [],
        database_ids: [],
        opening_statement: '',
        suggested_questions: [],
        shortcut_commands: [],
        variables: [],
        long_term_memory_enabled: false,
        long_term_memory_window: 10,
        fallback_answer: '',
        chat_background: '',
        ...tpl.config,
      },
      created_at: ts,
      updated_at: ts,
    };
    db.bots.push(bot);
    return ok({ bot_id: bot.bot_id });
  }),

  // ---------- 全局搜索 ----------
  http.get('/api/search', ({ request }) => {
    const keyword = new URL(request.url).searchParams.get('keyword') ?? '';
    return ok(searchAll(keyword));
  }),
];
