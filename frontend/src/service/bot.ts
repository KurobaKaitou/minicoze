import { get, post } from './http';
import type { Bot, BotConfig } from './types';

export const botApi = {
  list: (spaceId: number) => get<Bot[]>(`/bot/list?space_id=${spaceId}`),
  detail: (botId: number) => get<Bot>(`/bot/detail?bot_id=${botId}`),
  create: (payload: { space_id: number; name: string; description: string }) =>
    post<Bot>('/bot/create', payload),
  update: (payload: {
    bot_id: number;
    name?: string;
    description?: string;
    emoji?: string;
    config?: Partial<BotConfig>;
  }) => post<Bot>('/bot/update', payload),
  publish: (botId: number) => post<Bot>('/bot/publish', { bot_id: botId }),
  remove: (botId: number) => post<null>('/bot/delete', { bot_id: botId }),
};
