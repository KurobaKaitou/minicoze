import { get, post } from './http';
import type { Prompt } from './types';

export const promptApi = {
  // space_id 是雪花 ID（i64 的字符串形态），全链路按 string 传递，严禁 Number() 转换
  list: (spaceId: string) => get<Prompt[]>(`/prompt/list?space_id=${spaceId}`),
  create: (payload: {
    space_id: string;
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
