import { http } from 'msw';
import { db } from '../data';
import { fail, ok } from '../helpers';
import type { ModelDraft, ModelInfo } from '@/service/types';

/** api_key 仅保存在内存中，查询只回传脱敏值 */
const apiKeyStore = new Map<string, string>();

function maskKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '****';
  return `${key.slice(0, 4)}****${key.slice(-4)}`;
}

export const modelHandlers = [
  http.get('/api/model/list', () => ok(db.models)),

  http.post('/api/model/create', async ({ request }) => {
    const body = (await request.json()) as ModelDraft;
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '模型名称不能为空');
    if (db.models.some((m) => m.name === name))
      return fail(40004, '模型名称已存在');

    const model: ModelInfo = {
      model_id: `m_${Date.now().toString(36)}`,
      name,
      provider: body.provider ?? 'custom',
      base_url: body.base_url ?? '',
      api_key_masked: maskKey(body.api_key ?? ''),
      context_tokens: body.context_tokens ?? 8192,
      max_output_tokens: body.max_output_tokens ?? 4096,
      abilities: [],
      enabled: true,
      temperature: body.temperature ?? 0.7,
      top_p: body.top_p ?? 0.9,
    };
    apiKeyStore.set(model.model_id, body.api_key ?? '');
    db.models.push(model);
    return ok(model);
  }),

  http.post('/api/model/update', async ({ request }) => {
    const body = (await request.json()) as Partial<ModelDraft> & {
      model_id?: string;
    };
    const model = db.models.find((m) => m.model_id === body.model_id);
    if (!model) return fail(40402, '模型不存在');

    if (body.name !== undefined) model.name = body.name;
    if (body.provider !== undefined) model.provider = body.provider;
    if (body.base_url !== undefined) model.base_url = body.base_url;
    if (body.context_tokens !== undefined)
      model.context_tokens = body.context_tokens;
    if (body.max_output_tokens !== undefined)
      model.max_output_tokens = body.max_output_tokens;
    if (body.temperature !== undefined) model.temperature = body.temperature;
    if (body.top_p !== undefined) model.top_p = body.top_p;
    if (body.api_key) {
      apiKeyStore.set(model.model_id, body.api_key);
      model.api_key_masked = maskKey(body.api_key);
    }
    return ok(model);
  }),

  http.post('/api/model/toggle', async ({ request }) => {
    const body = (await request.json()) as {
      model_id?: string;
      enabled?: boolean;
    };
    const model = db.models.find((m) => m.model_id === body.model_id);
    if (!model) return fail(40402, '模型不存在');
    model.enabled = Boolean(body.enabled);
    return ok(model);
  }),

  http.post('/api/model/delete', async ({ request }) => {
    const body = (await request.json()) as { model_id?: string };
    const idx = db.models.findIndex((m) => m.model_id === body.model_id);
    if (idx < 0) return fail(40402, '模型不存在');
    db.models.splice(idx, 1);
    return ok(null);
  }),
];
