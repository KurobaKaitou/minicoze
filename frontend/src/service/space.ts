import { get } from './http';
import type { Space } from './types';

export const spaceApi = {
  list: () => get<Space[]>('/space/list'),
};
