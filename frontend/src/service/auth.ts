import { get, post, put } from './http';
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

export interface UpdateProfilePayload {
  name?: string;
  unique_name?: string;
  description?: string;
  locale?: string;
}

/**
 * 用户/账号域(后端 passport 模块,已对接真实接口)。
 * 会话通过 HttpOnly Cookie(session_key)维持,fetch 同源自动携带。
 */
export const authApi = {
  login: (payload: LoginPayload) => post<User>('/auth/login', payload),
  register: (payload: RegisterPayload) => post<User>('/auth/register', payload),
  logout: () => post<null>('/auth/logout'),
  /** 当前登录用户(GET /api/account/info) */
  me: () => get<User>('/account/info'),
  /** 更新资料(PUT /api/account/info),unique_name 需 4-20 字符且唯一 */
  update: (payload: UpdateProfilePayload) =>
    put<User>('/account/info', payload),
  changePassword: (payload: { old_password: string; new_password: string }) =>
    post<null>('/account/info/password', payload),
};
