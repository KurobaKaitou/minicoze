import { get, post } from './http';
import type { App, BotTemplate, PatToken } from './types';

export const appApi = {
  // space_id 是雪花 ID（i64 的字符串形态），全链路按 string 传递，严禁 Number() 转换
  list: (spaceId: string) => get<App[]>(`/app/list?space_id=${spaceId}`),
  create: (payload: {
    space_id: string;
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
  use: (payload: { template_id: number; space_id: string }) =>
    post<{ bot_id: number }>('/template/use', payload),
};

export interface SearchItem {
  type: 'bot' | 'workflow' | 'knowledge' | 'plugin' | 'prompt';
  /** 工作流 id 已字符串化，其余为 number */
  id: number | string;
  name: string;
  description: string;
  /** 跳转路由 */
  path: string;
}

export const searchApi = {
  global: (keyword: string) =>
    get<SearchItem[]>(`/search?keyword=${encodeURIComponent(keyword)}`),
};
