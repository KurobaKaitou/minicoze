import { get, post } from './http';
import type { Prompt } from './types';

export const promptApi = {
  list: (spaceId: number) => get<Prompt[]>(`/prompt/list?space_id=${spaceId}`),
  create: (payload: {
    space_id: number;
    name: string;
    description: string;
    content: string;
  }) => post<Prompt>('/prompt/create', payload),
  update: (payload: {
    prompt_id: number;
    name?: string;
    description?: string;
    content?: string;
  }) => post<Prompt>('/prompt/update', payload),
  remove: (promptId: number) =>
    post<null>('/prompt/delete', { prompt_id: promptId }),
};
