import { get, post } from './http';
import type { User } from './types';

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  email: string;
  password: string;
  name: string;
}

export const authApi = {
  login: (payload: LoginPayload) => post<User>('/auth/login', payload),
  register: (payload: RegisterPayload) => post<User>('/auth/register', payload),
  logout: () => post<null>('/auth/logout'),
  me: () => get<User>('/user/me'),
  update: (payload: { name?: string; avatar_emoji?: string }) =>
    post<User>('/user/update', payload),
  changePassword: (payload: { old_password: string; new_password: string }) =>
    post<null>('/user/password', payload),
};
