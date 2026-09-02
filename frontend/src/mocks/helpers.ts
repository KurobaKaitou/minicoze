import { HttpResponse } from 'msw';

/** 统一响应壳 { code, msg, data }，与后端约定一致 */
export const ok = <T>(data: T) =>
  HttpResponse.json({ code: 0, msg: 'ok', data });

export const fail = (code: number, msg: string, status = 200) =>
  HttpResponse.json({ code, msg, data: null }, { status });

export const unauthorized = () => fail(40100, '未登录或会话已过期', 401);

export const notFound = (msg = '资源不存在') => fail(40400, msg, 200);

export function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/** 解析请求 Cookie 头 */
export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get('cookie') ?? '';
  const out: Record<string, string> = {};
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx > 0) out[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  return out;
}
