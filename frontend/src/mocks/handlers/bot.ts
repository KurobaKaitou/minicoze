import { http } from 'msw';
import { db, defaultBotConfig } from '../data';
import { fail, ok } from '../helpers';
import type { BotConfig } from '@/service/types';
import type { MockBot, MockBotPublishRecord } from '../data';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();

/** 发布记录（内存态） */
const botPublishRecords: MockBotPublishRecord[] = [
  {
    record_id: 1,
    bot_id: 1,
    version: 'v1.1',
    channels: ['API'],
    operator: '小雨',
    published_at: NOW - 2 * DAY,
  },
];

function findBot(botId: number): MockBot | undefined {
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
    const bot: MockBot = {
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
    const body = (await request.json()) as {
      bot_id?: number;
      channels?: string[];
    };
    const bot = findBot(Number(body.bot_id));
    if (!bot) return fail(40401, '智能体不存在');
    bot.status = 'published';
    bot.updated_at = Date.now();
    botPublishRecords.push({
      record_id: botPublishRecords.length + 1,
      bot_id: bot.bot_id,
      version: `v1.${botPublishRecords.filter((r) => r.bot_id === bot.bot_id).length + 1}`,
      channels: body.channels?.length ? body.channels : ['API'],
      operator: '小雨',
      published_at: Date.now(),
    });
    return ok(bot);
  }),

  http.get('/api/bot/publish-history', ({ request }) => {
    const botId = Number(new URL(request.url).searchParams.get('bot_id'));
    return ok(
      botPublishRecords
        .filter((r) => r.bot_id === botId)
        .sort((a, b) => b.published_at - a.published_at),
    );
  }),

  http.post('/api/bot/delete', async ({ request }) => {
    const body = (await request.json()) as { bot_id?: number };
    const idx = db.bots.findIndex((b) => b.bot_id === Number(body.bot_id));
    if (idx < 0) return fail(40401, '智能体不存在');
    db.bots.splice(idx, 1);
    return ok(null);
  }),
];
