import { http } from 'msw';
import { db } from '../data';
import { fail, ok } from '../helpers';
import type { Plugin, PluginTool } from '@/service/types';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

function makeTools(
  pluginId: number,
  defs: [string, string, string][],
): PluginTool[] {
  return defs.map(([name, description, params], i) => ({
    tool_id: pluginId * 100 + i,
    plugin_id: pluginId,
    name,
    description,
    params,
    method: name.startsWith('get') || name.includes('search') ? 'get' : 'post',
    sub_url: `/v1/${name}`,
    // mock 的参数结构：把摘要里的 name:type 拆成结构化参数，
    // 让试运行表单在没有真实后端时也能渲染出来
    schema: params
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const [rawName, rawType] = s.split(':');
        return {
          name: rawName.replace(/\?$/, ''),
          in: 'query' as const,
          type: rawType || 'string',
          required: !rawName.endsWith('?'),
          description: '',
        };
      }),
  }));
}

db.plugins.push(
  {
    plugin_id: 1,
    space_id: '1',
    name: '必应搜索',
    description: '联网搜索实时信息，返回摘要与链接',
    source: 'openapi',
    base_url: 'https://api.bing.example.com',
    icon_uri: '🔍',
    spec: '',
    tools: makeTools(1, [
      ['web_search', '搜索网页', 'query:string, count?:integer'],
    ]),
    auth: { type: 'none' },
    created_at: now - 6 * DAY,
    updated_at: now - 2 * DAY,
  },
  {
    plugin_id: 2,
    space_id: '1',
    name: '墨迹天气',
    description: '查询城市实时与预报天气',
    source: 'openapi',
    base_url: 'https://api.moji.example.com',
    icon_uri: '🌤',
    spec: '',
    tools: makeTools(2, [
      ['get_weather', '查询实时天气', 'city:string'],
      ['get_forecast', '查询未来三天预报', 'city:string'],
    ]),
    auth: { type: 'api_key', key_masked: 'ak-****demo' },
    created_at: now - 6 * DAY,
    updated_at: now - 3 * DAY,
  },
  {
    plugin_id: 3,
    space_id: '1',
    name: '图片生成',
    description: '根据描述生成图片',
    source: 'manual',
    base_url: 'https://api.image.example.com',
    icon_uri: '🎨',
    spec: '',
    tools: makeTools(3, [
      ['text2image', '文生图', 'prompt:string, size?:string'],
    ]),
    auth: { type: 'none' },
    created_at: now - 4 * DAY,
    updated_at: now - 4 * DAY,
  },
  {
    plugin_id: 4,
    space_id: '1',
    name: '链接读取',
    description: '读取网页链接内容并转为文本',
    source: 'curl',
    icon_uri: '🔗',
    spec: '',
    tools: makeTools(4, [['read_url', '读取网页', 'url:string']]),
    auth: { type: 'none' },
    base_url: 'https://r.jina.ai',
    created_at: now - 3 * DAY,
    updated_at: now - 1 * DAY,
  },
);

function findPlugin(id: number): Plugin | undefined {
  return db.plugins.find((p) => p.plugin_id === id);
}

/** mock 的 spec 解析：数一数 spec 里的路径/接口关键字，生成对应数量的工具 */
function parseSpec(spec: string): [string, string, string][] {
  const toolDefs: [string, string, string][] = [];
  const pathMatches = spec.match(/"\/[^"]+"/g) ?? [];
  if (pathMatches.length > 0) {
    pathMatches.slice(0, 8).forEach((p, i) => {
      const path = p.replace(/"/g, '');
      toolDefs.push([
        path.split('/').filter(Boolean).join('_') || `tool_${i}`,
        `OpenAPI 导入的接口 ${path}`,
        'params:object',
      ]);
    });
    return toolDefs;
  }
  const curlMatch = spec.match(/curl\s+[^']*'([^']+)'/);
  if (curlMatch) {
    toolDefs.push([
      'curl_request',
      `cURL 导入：${curlMatch[1].slice(0, 40)}`,
      'params:object',
    ]);
    return toolDefs;
  }
  const jsonMatch = spec.match(/"name"\s*:\s*"([^"]+)"/g) ?? [];
  for (const m of jsonMatch.slice(0, 8)) {
    const name = m.split('"')[3];
    toolDefs.push([name, `JSON 导入的工具 ${name}`, 'params:object']);
  }
  if (toolDefs.length === 0) {
    toolDefs.push(['custom_tool', '手动创建的工具', 'params:object']);
  }
  return toolDefs;
}

export const pluginHandlers = [
  http.get('/api/plugin/list', ({ request }) => {
    const spaceId = new URL(request.url).searchParams.get('space_id') ?? '1';
    return ok(
      db.plugins
        .filter((p) => p.space_id === spaceId)
        .sort((a, b) => b.updated_at - a.updated_at),
    );
  }),

  http.get('/api/plugin/detail', ({ request }) => {
    const id = Number(new URL(request.url).searchParams.get('plugin_id'));
    const plugin = findPlugin(id);
    if (!plugin) return fail(40430, '插件不存在');
    return ok(plugin);
  }),

  http.post('/api/plugin/create', async ({ request }) => {
    const body = (await request.json()) as {
      space_id?: string;
      name?: string;
      description?: string;
      source?: 'openapi' | 'curl' | 'manual';
      spec?: string;
    };
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '插件名称不能为空');

    const plugin: Plugin = {
      plugin_id: Math.max(0, ...db.plugins.map((p) => p.plugin_id)) + 1,
      space_id: body.space_id ?? '1',
      name,
      description: body.description ?? '',
      icon_uri: '',
      source: body.source ?? 'manual',
      base_url: '',
      spec: body.spec ?? '',
      tools: makeTools(db.plugins.length + 1, parseSpec(body.spec ?? '')),
      auth: { type: 'none' },
      created_at: Date.now(),
      updated_at: Date.now(),
    };
    db.plugins.push(plugin);
    return ok(plugin);
  }),

  http.post('/api/plugin/delete', async ({ request }) => {
    const body = (await request.json()) as { plugin_id?: number };
    const idx = db.plugins.findIndex(
      (p) => p.plugin_id === Number(body.plugin_id),
    );
    if (idx < 0) return fail(40430, '插件不存在');
    db.plugins.splice(idx, 1);
    return ok(null);
  }),

  http.post('/api/plugin/auth/update', async ({ request }) => {
    const body = (await request.json()) as {
      plugin_id?: number;
      type?: 'none' | 'api_key';
      api_key?: string;
    };
    const plugin = findPlugin(Number(body.plugin_id));
    if (!plugin) return fail(40430, '插件不存在');
    plugin.auth = {
      type: body.type ?? 'none',
      key_masked: body.api_key
        ? `${body.api_key.slice(0, 3)}****${body.api_key.slice(-3)}`
        : plugin.auth.key_masked,
    };
    plugin.updated_at = Date.now();
    return ok(plugin);
  }),

  http.post('/api/plugin/ai-generate', async ({ request }) => {
    const body = (await request.json()) as {
      space_id?: string;
      description?: string;
    };
    const desc = (body.description ?? '').trim();
    if (!desc) return fail(40001, '请描述插件功能');
    // mock:按描述生成两个通用工具
    const plugin: Plugin = {
      plugin_id: Math.max(0, ...db.plugins.map((p) => p.plugin_id)) + 1,
      space_id: body.space_id ?? '1',
      name: `AI 生成 · ${desc.slice(0, 8)}`,
      description: desc,
      icon_uri: '✨',
      source: 'manual',
      base_url: '',
      spec: '',
      tools: makeTools(db.plugins.length + 1, [
        ['query', `${desc.slice(0, 12)}查询`, 'params:object'],
        ['execute', `${desc.slice(0, 12)}执行`, 'params:object'],
      ]),
      auth: { type: 'none' },
      created_at: Date.now(),
      updated_at: Date.now(),
    };
    db.plugins.push(plugin);
    return ok(plugin);
  }),

  http.post('/api/plugin/tool/debug', async ({ request }) => {
    const body = (await request.json()) as {
      tool_id?: number;
      input?: string;
    };
    let plugin: Plugin | undefined;
    for (const p of db.plugins) {
      if (p.tools.some((t) => t.tool_id === Number(body.tool_id))) {
        plugin = p;
        break;
      }
    }
    if (!plugin) return fail(40431, '工具不存在');
    // mock 按新契约回显「请求 + 响应」：前端形状与真实后端一致，
    // 切到真后端时页面无需改动
    const tool = plugin.tools.find((t) => t.tool_id === Number(body.tool_id));
    const query = String(body.input ?? '')
      .replace(/[{}"]/g, '')
      .replace(/,/g, '&')
      .replace(/:/g, '=');
    const url = `${plugin.base_url ?? ''}${tool?.sub_url ?? ''}${
      query ? `?${query}` : ''
    }`;
    return ok({
      status: 200,
      cost_ms: 120,
      request: {
        method: (tool?.method ?? 'get').toUpperCase(),
        url,
        headers: { 'Content-Type': 'application/json' },
      },
      response: JSON.stringify(
        {
          mock: true,
          tool: tool?.name,
          echo: body.input ?? '',
        },
        null,
        2,
      ),
    });
  }),
];
