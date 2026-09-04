import { get, post } from './http';
import type { Space, SpaceMember } from './types';

export const spaceApi = {
  list: () => get<Space[]>('/space/list'),
  members: (spaceId: number) =>
    get<SpaceMember[]>(`/space/members?space_id=${spaceId}`),
  invite: (payload: {
    space_id: number;
    email: string;
    role: 'admin' | 'member';
  }) => post<SpaceMember>('/space/invite', payload),
};
