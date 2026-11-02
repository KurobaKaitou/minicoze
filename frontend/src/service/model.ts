import { get, post } from './http';
import type {
  ModelDraft,
  ModelInfo,
  ModelPricing,
  ModelProviderDraft,
  ModelProviderInfo,
  ModelSyncResult,
} from './types';

/**
 * 供应商：先接入供应商（protocol + base_url + api_key），
 * 再从供应商「同步模型」拉取模型列表 upsert 入库。
 */
export const providerApi = {
  list: () => get<ModelProviderInfo[]>('/model_provider/list'),
  create: (payload: ModelProviderDraft) =>
    post<ModelProviderInfo>('/model_provider/create', payload),
  update: (payload: Partial<ModelProviderDraft> & { provider_id: string }) =>
    post<ModelProviderInfo>('/model_provider/update', payload),
  toggle: (providerId: string, enabled: boolean) =>
    post<ModelProviderInfo>('/model_provider/toggle', {
      provider_id: providerId,
      enabled,
    }),
  /** 删除供应商会级联删除其下同步的模型 */
  remove: (providerId: string) =>
    post<null>('/model_provider/delete', { provider_id: providerId }),
  /** 拉取供应商远端模型列表并 upsert（provider_id + name 去重） */
  sync: (providerId: string) =>
    post<ModelSyncResult>('/model_provider/sync', { provider_id: providerId }),
};

export const modelApi = {
  list: () => get<ModelInfo[]>('/model/list'),
  /** 手动录入单个模型（source=manual） */
  create: (payload: ModelDraft) => post<ModelInfo>('/model/create', payload),
  /** pricing 只有 update 接口支持（CreateModelRequest 没有该字段）；结构化对象，{} = 清空定价 */
  update: (
    payload: Partial<ModelDraft> & { model_id: string; pricing?: ModelPricing },
  ) => post<ModelInfo>('/model/update', payload),
  toggle: (modelId: string, enabled: boolean) =>
    post<ModelInfo>('/model/toggle', { model_id: modelId, enabled }),
  remove: (modelId: string) =>
    post<null>('/model/delete', { model_id: modelId }),
};
