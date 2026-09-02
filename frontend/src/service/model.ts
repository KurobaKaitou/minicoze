import { get, post } from './http';
import type { ModelDraft, ModelInfo } from './types';

export const modelApi = {
  list: () => get<ModelInfo[]>('/model/list'),
  create: (payload: ModelDraft) => post<ModelInfo>('/model/create', payload),
  update: (payload: Partial<ModelDraft> & { model_id: string }) =>
    post<ModelInfo>('/model/update', payload),
  toggle: (modelId: string, enabled: boolean) =>
    post<ModelInfo>('/model/toggle', { model_id: modelId, enabled }),
  remove: (modelId: string) =>
    post<null>('/model/delete', { model_id: modelId }),
};
