/**
 * 统一请求封装：约定响应壳 { code, msg, data }，code=0 为成功。
 * 401 时跳转登录页并携带回跳地址。
 * MSW 关闭后，所有请求经 Vite proxy /api → Go 后端，页面代码零改动。
 */
export class ApiError extends Error {
  code: number;

  constructor(msg: string, code: number) {
    super(msg);
    this.name = 'ApiError';
    this.code = code;
  }
}

export interface ApiEnvelope<T> {
  code: number;
  msg: string;
  data: T;
}

export async function request<T>(
  path: string,
  init?: RequestInit & { json?: unknown },
): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(`/api${path}`, {
    ...rest,
    headers: {
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(rest.headers ?? {}),
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });

  if (res.status === 401) {
    if (!location.pathname.startsWith('/login')) {
      const redirect = encodeURIComponent(location.pathname + location.search);
      location.href = `/login?redirect=${redirect}`;
    }
    throw new ApiError('未登录或会话已过期', 40100);
  }

  const body = (await res.json()) as ApiEnvelope<T>;
  if (body.code !== 0) {
    throw new ApiError(body.msg || `请求失败（${body.code}）`, body.code);
  }
  return body.data;
}

export const get = <T>(path: string) => request<T>(path);

export const post = <T>(path: string, json?: unknown) =>
  request<T>(path, { method: 'POST', json });
