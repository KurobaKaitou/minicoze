import { get, post } from './http';
import type { Plugin, PluginSource, ToolDebugResult } from './types';

/**
 * 插件域：插件 = 一个 OpenAPI 服务，工具 = 其中的一个 operation。
 * ID 契约：后端 i64 在 JSON 边界统一字符串化，但 plugin_id / tool_id 沿用数字
 * （与 agent_id 的 string 不同，见 idl/plugin.go/plugin.go.thrift 的 js_conv 标注）。
 */
export const pluginApi = {
  list: (spaceId: number) => get<Plugin[]>(`/plugin/list?space_id=${spaceId}`),
  /** 详情比列表多返回每个工具的完整参数结构（试运行要用） */
  detail: (pluginId: number) =>
    get<Plugin>(`/plugin/detail?plugin_id=${pluginId}`),
  /** 从 OpenAPI/cURL 导入或手动创建；后端解析 spec 得到工具与 base_url */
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
  /** AI 生成插件：按自然语言描述生成工具 schema */
  aiGenerate: (payload: { space_id: number; description: string }) =>
    post<Plugin>('/plugin/ai-generate', payload),
  remove: (pluginId: number) =>
    post<null>('/plugin/delete', { plugin_id: pluginId }),

  /** 工具试运行：发真实请求，回显请求与响应 */
  debugTool: (payload: {
    plugin_id: number;
    tool_id: number;
    input: string;
  }) => post<ToolDebugResult>('/plugin/tool/debug', payload),
};
