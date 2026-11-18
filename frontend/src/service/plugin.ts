import { get, post } from './http';
import type { Plugin, PluginSource, ToolDebugResult } from './types';

/**
 * 插件域：插件 = 一个 OpenAPI 服务，工具 = 其中的一个 operation。
 *
 * ID 契约（与 agent / conversation 域不同，别照抄）：
 *   - plugin_id / tool_id 是 IDENTITY 业务 ID，JSON 边界就是 number
 *   - space_id 是雪花 ID，后端做了字符串化，前端必须按 string 传 —— 当 number
 *     会在 JSON.parse 时静默丢精度，回传后端就查不到数据
 */

/**
 * 兜底：后端 `tools` 在 IDL 里是 required list，但 thriftgo 不强制 ——
 * 无工具的插件（如「手动创建」的空壳）曾返回 `"tools": null`。
 * 渲染期 `p.tools.length` / `.map` 抛异常会把**整页**打崩（不是只崩一张卡片），
 * 所以在 API 边界统一收敛成 []。后端已同步修正，这里是防御性兜底。
 */
const withTools = (plugin: Plugin): Plugin => ({
  ...plugin,
  tools: plugin.tools ?? [],
});

const withToolsList = (plugins: Plugin[]): Plugin[] => plugins.map(withTools);

export const pluginApi = {
  /** 空间内全部插件（空间成员共享可见），updated_at 倒序 */
  list: (spaceId: string) =>
    get<Plugin[]>(`/plugin/list?space_id=${spaceId}`).then(withToolsList),
  /** 详情比列表多保证返回每个工具的完整参数结构（试运行要用）；ID 是 IDENTITY，string/number 都收 */
  detail: (pluginId: string | number) =>
    get<Plugin>(`/plugin/detail?plugin_id=${pluginId}`).then(withTools),
  /** 从 OpenAPI/cURL 导入或手动创建；后端解析 spec 得到工具与 base_url */
  create: (payload: {
    space_id: string;
    name: string;
    description?: string;
    icon_uri?: string;
    source: PluginSource;
    spec?: string;
  }) => post<Plugin>('/plugin/create', payload).then(withTools),
  /** 改展示信息：字段全部可选，未传即不改 */
  update: (payload: {
    plugin_id: number;
    name?: string;
    description?: string;
    icon_uri?: string;
  }) => post<Plugin>('/plugin/update', payload).then(withTools),
  /**
   * 切鉴权。api_key 三态语义：
   *   不传 → 不改已存的 key（仅切 type）；传 '' → 清空；传值 → 覆盖
   */
  updateAuth: (payload: {
    plugin_id: number;
    type: 'none' | 'api_key';
    api_key?: string;
  }) => post<Plugin>('/plugin/auth/update', payload).then(withTools),
  /** 重新导入：按 (sub_url, method) upsert 工具，文档里已消失的工具会被软删 */
  reimport: (payload: { plugin_id: number; spec: string }) =>
    post<Plugin>('/plugin/spec/update', payload).then(withTools),
  /** AI 生成插件：按自然语言描述生成 OpenAPI 文档并落库 */
  aiGenerate: (payload: { space_id: string; description: string }) =>
    post<Plugin>('/plugin/ai-generate', payload).then(withTools),
  remove: (pluginId: number) =>
    post<null>('/plugin/delete', { plugin_id: pluginId }),

  /** 工具试运行：发真实请求，回显请求与响应 */
  debugTool: (payload: {
    plugin_id: number;
    tool_id: number;
    input?: string;
  }) => post<ToolDebugResult>('/plugin/tool/debug', payload),
};
