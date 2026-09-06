import { http } from 'msw';
import {
  db,
  sessionStore,
  skillResourceSeed,
  SESSION_COOKIE,
  type MockUser,
} from '../data';
import { fail, ok, parseCookies } from '../helpers';

interface SpaceMember {
  user_id: number;
  name: string;
  role: 'owner' | 'admin' | 'member';
  joined_at: number;
}

const spaceMembers: SpaceMember[] = [
  {
    user_id: 1,
    name: '小雨',
    role: 'owner',
    joined_at: Date.now() - 30 * 24 * 60 * 60 * 1000,
  },
];

function findUserBySession(request: Request): MockUser | undefined {
  const key = parseCookies(request)[SESSION_COOKIE];
  if (!key) return undefined;
  const userId = sessionStore.get(key);
  if (userId === undefined) return undefined;
  return db.users.find((u) => u.user_id === String(userId));
}

export const miscHandlers = [
  http.get('/api/space/list', () => ok(db.spaces)),

  http.get('/api/skill/resources', () => ok(skillResourceSeed)),

  http.get('/api/space/members', ({ request }) => {
    const spaceId = Number(
      new URL(request.url).searchParams.get('space_id') ?? 1,
    );
    const space = db.spaces.find((s) => s.space_id === spaceId);
    if (!space) return fail(40490, '空间不存在');
    return ok(spaceMembers);
  }),

  http.post('/api/space/invite', async ({ request }) => {
    const body = (await request.json()) as {
      space_id?: number;
      email?: string;
      role?: 'admin' | 'member';
    };
    const email = (body.email ?? '').trim();
    if (!/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(email))
      return fail(40001, '邮箱格式不正确');
    const existing = db.users.find((u) => u.email === email);
    const member: SpaceMember = {
      user_id: existing ? Number(existing.user_id) : db.users.length + 100,
      name: existing?.name ?? email.split('@')[0],
      role: body.role ?? 'member',
      joined_at: Date.now(),
    };
    spaceMembers.push(member);
    return ok(member);
  }),

  http.post('/api/user/update', async ({ request }) => {
    const body = (await request.json()) as {
      name?: string;
      avatar_emoji?: string;
    };
    const user = findUserBySession(request);
    if (!user) return fail(40100, '未登录', 401);
    if (body.name !== undefined) user.name = body.name;
    if (body.avatar_emoji !== undefined) user.avatar_emoji = body.avatar_emoji;
    const { password: _p, ...safe } = user;
    return ok(safe);
  }),

  http.post('/api/user/password', async ({ request }) => {
    const body = (await request.json()) as {
      old_password?: string;
      new_password?: string;
    };
    const user = findUserBySession(request);
    if (!user) return fail(40100, '未登录', 401);
    if (user.password !== body.old_password) return fail(40005, '原密码不正确');
    if ((body.new_password ?? '').length < 6)
      return fail(40002, '新密码至少 6 位');
    user.password = body.new_password ?? user.password;
    return ok(null);
  }),
];
