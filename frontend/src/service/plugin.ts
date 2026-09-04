import { get, post } from './http';
import type { Plugin, PluginSource } from './types';

export const pluginApi = {
  list: (spaceId: number) => get<Plugin[]>(`/plugin/list?space_id=${spaceId}`),
  detail: (pluginId: number) =>
    get<Plugin>(`/plugin/detail?plugin_id=${pluginId}`),
  /** 从 OpenAPI/JSON/cURL 导入或手动创建（mock 解析 spec 生成工具） */
  create: (payload: {
    space_id: number;
    name: string;
    description: string;
    source: PluginSource;
    spec?: string;
  }) => post<Plugin>('/plugin/create', payload),
  updateAuth: (payload: {
    plugin_id: number;
    type: 'none' | 'api_key';
    api_key?: string;
  }) => post<Plugin>('/plugin/auth/update', payload),
  /** AI 生成插件：mock 按描述生成工具 schema */
  aiGenerate: (payload: { space_id: number; description: string }) =>
    post<Plugin>('/plugin/ai-generate', payload),
  remove: (pluginId: number) =>
    post<null>('/plugin/delete', { plugin_id: pluginId }),

  /** 工具在线调试（mock 返回固定成功样例） */
  debugTool: (payload: { plugin_id: number; tool_id: number; input: string }) =>
    post<Record<string, unknown>>('/plugin/tool/debug', payload),
};
