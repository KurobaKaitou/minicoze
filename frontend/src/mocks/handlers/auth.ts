import { http, HttpResponse } from 'msw';
import {
  db,
  SESSION_COOKIE,
  sessionStore,
  persistSessions,
  type MockUser,
} from '../data';
import { fail, ok, unauthorized } from '../helpers';

/** sessionKey 生成 */
function newSessionKey(): string {
  return `sess_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

function sessionCookie(key: string, maxAge: number): Record<string, string> {
  return {
    'Set-Cookie': `${SESSION_COOKIE}=${key}; Path=/; Max-Age=${maxAge}`,
  };
}

function stripPassword(u: MockUser) {
  const { password: _password, ...user } = u;
  return user;
}

/**
 * 读取会话 cookie。
 * 注意：不能从 request.headers 里读 Cookie —— 它是浏览器 forbidden header，
 * MSW 转发到页面侧的 Request 对象里会被剥掉；handler 跑在页面上下文，
 * 直接读 document.cookie 即可。
 */
function readSessionKey(): string | undefined {
  const pair = document.cookie
    .split(';')
    .find((c) => c.trim().startsWith(`${SESSION_COOKIE}=`));
  return pair?.split('=')[1]?.trim() || undefined;
}

function findUserBySession(_request: Request): MockUser | undefined {
  const key = readSessionKey();
  if (!key) return undefined;
  const userId = sessionStore.get(key);
  if (!userId) return undefined;
  return db.users.find((u) => u.user_id === userId);
}

const emailPattern = /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/;

export const authHandlers = [
  http.post('/api/auth/register', async ({ request }) => {
    const body = (await request.json()) as {
      email?: string;
      password?: string;
      name?: string;
    };
    const email = (body.email ?? '').trim();
    const password = body.password ?? '';
    const name = (body.name ?? '').trim() || email.split('@')[0];

    if (!emailPattern.test(email)) return fail(40001, '邮箱格式不正确');
    if (password.length < 6) return fail(40002, '密码至少 6 位');
    if (db.users.some((u) => u.email === email))
      return fail(40003, '该邮箱已注册，请直接登录');

    const user: MockUser = {
      user_id: db.users.length + 1,
      name,
      unique_name: name,
      email,
      locale: 'zh-CN',
      password,
    };
    db.users.push(user);

    const key = newSessionKey();
    sessionStore.set(key, user.user_id);
    persistSessions();
    return HttpResponse.json(
      { code: 0, msg: 'ok', data: stripPassword(user) },
      { headers: sessionCookie(key, 7 * 24 * 3600) },
    );
  }),

  http.post('/api/auth/login', async ({ request }) => {
    const body = (await request.json()) as {
      email?: string;
      password?: string;
    };
    const email = (body.email ?? '').trim();
    const password = body.password ?? '';

    if (!email || !password) return fail(40001, '请输入邮箱和密码');

    // mock 便捷逻辑：不存在的邮箱自动注册（真实后端会校验密码）
    let user = db.users.find((u) => u.email === email);
    if (!user) {
      user = {
        user_id: db.users.length + 1,
        name: email.split('@')[0],
        unique_name: email.split('@')[0],
        email,
        locale: 'zh-CN',
        password,
      };
      db.users.push(user);
    }

    const key = newSessionKey();
    sessionStore.set(key, user.user_id);
    persistSessions();
    return HttpResponse.json(
      { code: 0, msg: 'ok', data: stripPassword(user) },
      { headers: sessionCookie(key, 7 * 24 * 3600) },
    );
  }),

  http.post('/api/auth/logout', () =>
    HttpResponse.json(
      { code: 0, msg: 'ok', data: null },
      { headers: sessionCookie('', 0) },
    ),
  ),

  http.get('/api/user/me', ({ request }) => {
    const user = findUserBySession(request);
    if (!user) return unauthorized();
    return ok(stripPassword(user));
  }),
];
