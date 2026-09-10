import { http } from 'msw';
import { db } from '../data';
import { fail, ok, sleep } from '../helpers';
import type {
  ModelDraft,
  ModelInfo,
  ModelProviderDraft,
  ModelProviderInfo,
  ModelType,
  ProviderProtocol,
} from '@/service/types';

function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '****';
  return `${key.slice(0, 4)}****${key.slice(-4)}`;
}

/**
 * 各协议族的 canned 远端模型列表，模拟
 * openai 兼容 GET /v1/models 与 ollama GET /api/tags 的返回。
 */
const REMOTE_MODELS: Record<
  ProviderProtocol,
  { name: string; display_name: string }[]
> = {
  openai: [
    { name: 'gpt-4o', display_name: 'GPT-4o' },
    { name: 'gpt-4o-mini', display_name: 'GPT-4o mini' },
    { name: 'text-embedding-3-small', display_name: 'Text Embedding 3 Small' },
  ],
  ollama: [
    { name: 'qwen2.5:7b', display_name: 'Qwen2.5 7B' },
    { name: 'llama3.1:8b', display_name: 'Llama 3.1 8B' },
    { name: 'nomic-embed-text', display_name: 'Nomic Embed Text' },
  ],
};

/** 按模型名猜类型：远端列表端点不带 type */
function guessType(name: string): ModelType {
  if (/embed|bge/i.test(name)) return 1;
  if (/rerank/i.test(name)) return 2;
  return 0;
}

/** 同步模型的默认参数元数据（远端同样拿不到，给聊天三件套兜底） */
const defaultParamMeta: ModelInfo['parameters'] = [
  {
    name: 'temperature',
    label: '温度',
    type: 'float',
    min: 0,
    max: 2,
    default: 0.7,
  },
  {
    name: 'top_p',
    label: 'Top P',
    type: 'float',
    min: 0,
    max: 1,
    default: 0.9,
  },
  {
    name: 'max_tokens',
    label: '最大回复长度',
    type: 'int',
    min: 1,
    max: 8192,
    default: 2048,
  },
];

let providerSeq = 100;
let modelSeq = 100;
const nextId = (prefix: string, seq: number) => `${prefix}_${seq}`;

function joinProviderName(m: ModelInfo): ModelInfo {
  const p = db.modelProviders.find((p) => p.provider_id === m.provider_id);
  return { ...m, provider_name: p?.name };
}

export const modelHandlers = [
  // ---------- 供应商 ----------

  http.get('/api/model_provider/list', () => ok(db.modelProviders)),

  http.post('/api/model_provider/create', async ({ request }) => {
    const body = (await request.json()) as ModelProviderDraft;
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '供应商名称不能为空');
    if (!REMOTE_MODELS[body.protocol]) return fail(40001, '不支持的协议族');
    if (db.modelProviders.some((p) => p.name === name))
      return fail(40004, '供应商名称已存在');

    const now = Date.now();
    const provider: ModelProviderInfo = {
      provider_id: nextId('p', ++providerSeq),
      name,
      protocol: body.protocol,
      api_protocol: body.api_protocol ?? 'openai-completions',
      base_url: body.base_url?.trim() ?? '',
      api_key_masked: maskKey(body.api_key ?? ''),
      status: 1,
      created_at: now,
      updated_at: now,
    };
    db.modelProviders.push(provider);
    return ok(provider);
  }),

  http.post('/api/model_provider/update', async ({ request }) => {
    const body = (await request.json()) as Partial<ModelProviderDraft> & {
      provider_id?: string;
    };
    const provider = db.modelProviders.find(
      (p) => p.provider_id === body.provider_id,
    );
    if (!provider) return fail(40402, '供应商不存在');

    if (body.name !== undefined) {
      const name = body.name.trim();
      if (!name) return fail(40001, '供应商名称不能为空');
      if (
        db.modelProviders.some(
          (p) => p.name === name && p.provider_id !== provider.provider_id,
        )
      )
        return fail(40004, '供应商名称已存在');
      provider.name = name;
    }
    if (body.protocol !== undefined) provider.protocol = body.protocol;
    if (body.api_protocol !== undefined)
      provider.api_protocol = body.api_protocol;
    if (body.base_url !== undefined) provider.base_url = body.base_url.trim();
    if (body.api_key) provider.api_key_masked = maskKey(body.api_key); // 留空 = 不修改
    provider.updated_at = Date.now();
    return ok(provider);
  }),

  http.post('/api/model_provider/toggle', async ({ request }) => {
    const body = (await request.json()) as {
      provider_id?: string;
      enabled?: boolean;
    };
    const provider = db.modelProviders.find(
      (p) => p.provider_id === body.provider_id,
    );
    if (!provider) return fail(40402, '供应商不存在');
    provider.status = body.enabled ? 1 : 0;
    provider.updated_at = Date.now();
    return ok(provider);
  }),

  http.post('/api/model_provider/delete', async ({ request }) => {
    const body = (await request.json()) as { provider_id?: string };
    const idx = db.modelProviders.findIndex(
      (p) => p.provider_id === body.provider_id,
    );
    if (idx < 0) return fail(40402, '供应商不存在');
    const [removed] = db.modelProviders.splice(idx, 1);
    // 级联删除该供应商下的模型（对齐后端语义）
    for (let i = db.models.length - 1; i >= 0; i--) {
      if (db.models[i].provider_id === removed.provider_id)
        db.models.splice(i, 1);
    }
    return ok(null);
  }),

  http.post('/api/model_provider/sync', async ({ request }) => {
    const body = (await request.json()) as { provider_id?: string };
    const provider = db.modelProviders.find(
      (p) => p.provider_id === body.provider_id,
    );
    if (!provider) return fail(40402, '供应商不存在');

    await sleep(600); // 模拟远端列表请求延迟

    let added = 0;
    let updated = 0;
    for (const remote of REMOTE_MODELS[provider.protocol]) {
      const existing = db.models.find(
        (m) => m.provider_id === provider.provider_id && m.name === remote.name,
      );
      if (existing) {
        updated++;
        continue; // 同步只补缺，不覆盖手动调整（type/capability 等）
      }
      const now = Date.now();
      db.models.push({
        model_id: nextId('m', ++modelSeq),
        provider_id: provider.provider_id,
        provider_name: provider.name,
        name: remote.name,
        display_name: remote.display_name,
        type: guessType(remote.name),
        // 列表端点拿不到事实属性，0 = 未知，由用户手填
        context_window: 0,
        max_output_tokens: 0,
        capability: {},
        parameters: defaultParamMeta,
        source: 1,
        status: 1,
        created_at: now,
        updated_at: now,
      });
      added++;
    }
    return ok({ added, updated });
  }),

  // ---------- 模型 ----------

  http.get('/api/model/list', () =>
    ok(db.models.map((m) => joinProviderName(m))),
  ),

  http.post('/api/model/create', async ({ request }) => {
    const body = (await request.json()) as ModelDraft;
    const provider = db.modelProviders.find(
      (p) => p.provider_id === body.provider_id,
    );
    if (!provider) return fail(40402, '供应商不存在');
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '模型名称不能为空');
    if (
      db.models.some(
        (m) => m.provider_id === provider.provider_id && m.name === name,
      )
    )
      return fail(40004, '该供应商下已存在同名模型');

    const now = Date.now();
    const model: ModelInfo = {
      model_id: nextId('m', ++modelSeq),
      provider_id: provider.provider_id,
      provider_name: provider.name,
      name,
      display_name: body.display_name?.trim() || name,
      type: body.type ?? 0,
      context_window: body.context_window ?? 0,
      max_output_tokens: body.max_output_tokens ?? 0,
      capability: body.capability ?? {},
      parameters: defaultParamMeta,
      source: 2,
      status: 1,
      created_at: now,
      updated_at: now,
    };
    db.models.push(model);
    return ok(joinProviderName(model));
  }),

  http.post('/api/model/update', async ({ request }) => {
    const body = (await request.json()) as Partial<ModelDraft> & {
      model_id?: string;
    };
    const model = db.models.find((m) => m.model_id === body.model_id);
    if (!model) return fail(40402, '模型不存在');

    // name 是同步去重键，不接受修改
    if (body.display_name !== undefined) model.display_name = body.display_name;
    if (body.type !== undefined) model.type = body.type;
    if (body.context_window !== undefined)
      model.context_window = body.context_window;
    if (body.max_output_tokens !== undefined)
      model.max_output_tokens = body.max_output_tokens;
    if (body.capability !== undefined) model.capability = body.capability;
    model.updated_at = Date.now();
    return ok(joinProviderName(model));
  }),

  http.post('/api/model/toggle', async ({ request }) => {
    const body = (await request.json()) as {
      model_id?: string;
      enabled?: boolean;
    };
    const model = db.models.find((m) => m.model_id === body.model_id);
    if (!model) return fail(40402, '模型不存在');
    model.status = body.enabled ? 1 : 0;
    model.updated_at = Date.now();
    return ok(joinProviderName(model));
  }),

  http.post('/api/model/delete', async ({ request }) => {
    const body = (await request.json()) as { model_id?: string };
    const idx = db.models.findIndex((m) => m.model_id === body.model_id);
    if (idx < 0) return fail(40402, '模型不存在');
    db.models.splice(idx, 1);
    return ok(null);
  }),
];
