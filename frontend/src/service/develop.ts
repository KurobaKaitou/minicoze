import { get, post } from './http';
import type { App, BotTemplate, PatToken } from './types';

export const appApi = {
  list: (spaceId: number) => get<App[]>(`/app/list?space_id=${spaceId}`),
  create: (payload: {
    space_id: number;
    name: string;
    description: string;
    workflow_ids: number[];
  }) => post<App>('/app/create', payload),
  publish: (appId: number) => post<App>('/app/publish', { app_id: appId }),
  remove: (appId: number) => post<null>('/app/delete', { app_id: appId }),
};

export const developApi = {
  listTokens: () => get<PatToken[]>('/develop/token/list'),
  createToken: (payload: { name: string }) =>
    post<PatToken>('/develop/token/create', payload),
  deleteToken: (tokenId: number) =>
    post<null>('/develop/token/delete', { token_id: tokenId }),
};

export const templateApi = {
  list: () => get<BotTemplate[]>('/template/list'),
  /** 使用模板：创建一个带预设配置的智能体 */
  use: (payload: { template_id: number; space_id: number }) =>
    post<{ bot_id: number }>('/template/use', payload),
};

export interface SearchItem {
  type: 'bot' | 'workflow' | 'knowledge' | 'plugin' | 'prompt';
  id: number;
  name: string;
  description: string;
  /** 跳转路由 */
  path: string;
}

export const searchApi = {
  global: (keyword: string) =>
    get<SearchItem[]>(`/search?keyword=${encodeURIComponent(keyword)}`),
};
