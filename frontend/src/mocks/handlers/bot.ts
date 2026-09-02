import { http } from 'msw';
import { db, defaultBotConfig } from '../data';
import { fail, ok } from '../helpers';
import type { Bot, BotConfig } from '@/service/types';

function findBot(botId: number): Bot | undefined {
  return db.bots.find((b) => b.bot_id === botId);
}

export const botHandlers = [
  http.get('/api/bot/list', ({ request }) => {
    const spaceId = Number(
      new URL(request.url).searchParams.get('space_id') ?? 1,
    );
    const bots = db.bots
      .filter((b) => b.space_id === spaceId)
      .sort((a, b) => b.updated_at - a.updated_at);
    return ok(bots);
  }),

  http.get('/api/bot/detail', ({ request }) => {
    const botId = Number(new URL(request.url).searchParams.get('bot_id'));
    const bot = findBot(botId);
    if (!bot) return fail(40401, '智能体不存在');
    return ok(bot);
  }),

  http.post('/api/bot/create', async ({ request }) => {
    const body = (await request.json()) as {
      space_id?: number;
      name?: string;
      description?: string;
    };
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '智能体名称不能为空');

    const now = Date.now();
    const bot: Bot = {
      bot_id: Math.max(0, ...db.bots.map((b) => b.bot_id)) + 1,
      space_id: body.space_id ?? 1,
      name,
      description: body.description ?? '',
      emoji: '🤖',
      status: 'draft',
      config: defaultBotConfig(),
      created_at: now,
      updated_at: now,
    };
    db.bots.push(bot);
    return ok(bot);
  }),

  http.post('/api/bot/update', async ({ request }) => {
    const body = (await request.json()) as {
      bot_id?: number;
      name?: string;
      description?: string;
      emoji?: string;
      config?: Partial<BotConfig>;
    };
    const bot = findBot(Number(body.bot_id));
    if (!bot) return fail(40401, '智能体不存在');

    if (body.name !== undefined) bot.name = body.name;
    if (body.description !== undefined) bot.description = body.description;
    if (body.emoji !== undefined) bot.emoji = body.emoji;
    if (body.config) bot.config = { ...bot.config, ...body.config };
    bot.updated_at = Date.now();
    return ok(bot);
  }),

  http.post('/api/bot/publish', async ({ request }) => {
    const body = (await request.json()) as { bot_id?: number };
    const bot = findBot(Number(body.bot_id));
    if (!bot) return fail(40401, '智能体不存在');
    bot.status = 'published';
    bot.updated_at = Date.now();
    return ok(bot);
  }),

  http.post('/api/bot/delete', async ({ request }) => {
    const body = (await request.json()) as { bot_id?: number };
    const idx = db.bots.findIndex((b) => b.bot_id === Number(body.bot_id));
    if (idx < 0) return fail(40401, '智能体不存在');
    db.bots.splice(idx, 1);
    return ok(null);
  }),
];
