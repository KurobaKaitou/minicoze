import { http } from 'msw';
import { db } from '../data';
import { fail, ok } from '../helpers';
import type { DatabaseTable, FieldType } from '@/service/types';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

db.databases.push(
  {
    database_id: 1,
    space_id: 1,
    name: '客户信息表',
    description: '客户基础信息，支持智能体查询',
    fields: [
      { name: 'name', type: 'string', description: '客户姓名', required: true },
      {
        name: 'phone',
        type: 'string',
        description: '联系电话',
        required: false,
      },
      {
        name: 'vip',
        type: 'boolean',
        description: '是否 VIP',
        required: false,
      },
      {
        name: 'created_at',
        type: 'time',
        description: '创建时间',
        required: false,
      },
    ],
    rows: [
      {
        name: '张三',
        phone: '13800000001',
        vip: true,
        created_at: '2026-08-01',
      },
      {
        name: '李四',
        phone: '13800000002',
        vip: false,
        created_at: '2026-08-12',
      },
      {
        name: '王五',
        phone: '13800000003',
        vip: true,
        created_at: '2026-08-20',
      },
    ],
    created_at: now - 5 * DAY,
    updated_at: now - 1 * DAY,
  },
  {
    database_id: 2,
    space_id: 1,
    name: '订单记录表',
    description: '订单流水数据',
    fields: [
      {
        name: 'order_no',
        type: 'string',
        description: '订单号',
        required: true,
      },
      { name: 'amount', type: 'number', description: '金额', required: true },
      { name: 'status', type: 'string', description: '状态', required: false },
    ],
    rows: [
      { order_no: 'SO20260801001', amount: 199.0, status: 'paid' },
      { order_no: 'SO20260815002', amount: 89.5, status: 'pending' },
    ],
    created_at: now - 3 * DAY,
    updated_at: now - 2 * DAY,
  },
);

function findTable(id: number): DatabaseTable | undefined {
  return db.databases.find((d) => d.database_id === id);
}

function checkType(value: unknown, type: FieldType): boolean {
  switch (type) {
    case 'string':
    case 'time':
      return typeof value === 'string';
    case 'integer':
      return Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && !Number.isNaN(value);
    case 'boolean':
      return typeof value === 'boolean';
    default:
      return true;
  }
}

export const databaseHandlers = [
  http.get('/api/database/list', ({ request }) => {
    const spaceId = Number(
      new URL(request.url).searchParams.get('space_id') ?? 1,
    );
    return ok(
      db.databases
        .filter((d) => d.space_id === spaceId)
        .sort((a, b) => b.updated_at - a.updated_at),
    );
  }),

  http.get('/api/database/detail', ({ request }) => {
    const id = Number(new URL(request.url).searchParams.get('database_id'));
    const table = findTable(id);
    if (!table) return fail(40440, '数据表不存在');
    return ok(table);
  }),

  http.post('/api/database/create', async ({ request }) => {
    const body = (await request.json()) as {
      space_id?: number;
      name?: string;
      description?: string;
      fields?: DatabaseTable['fields'];
    };
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '数据表名称不能为空');
    if (!body.fields?.length) return fail(40001, '至少需要一个字段');

    const table: DatabaseTable = {
      database_id: Math.max(0, ...db.databases.map((d) => d.database_id)) + 1,
      space_id: body.space_id ?? 1,
      name,
      description: body.description ?? '',
      fields: body.fields,
      rows: [],
      created_at: Date.now(),
      updated_at: Date.now(),
    };
    db.databases.push(table);
    return ok(table);
  }),

  http.post('/api/database/delete', async ({ request }) => {
    const body = (await request.json()) as { database_id?: number };
    const idx = db.databases.findIndex(
      (d) => d.database_id === Number(body.database_id),
    );
    if (idx < 0) return fail(40440, '数据表不存在');
    db.databases.splice(idx, 1);
    return ok(null);
  }),

  http.post('/api/database/fields/update', async ({ request }) => {
    const body = (await request.json()) as {
      database_id?: number;
      fields?: DatabaseTable['fields'];
    };
    const table = findTable(Number(body.database_id));
    if (!table) return fail(40440, '数据表不存在');
    if (!body.fields?.length) return fail(40001, '至少需要一个字段');
    table.fields = body.fields;
    table.updated_at = Date.now();
    return ok(table);
  }),

  http.post('/api/database/mock-rows', async ({ request }) => {
    const body = (await request.json()) as { database_id?: number };
    const table = findTable(Number(body.database_id));
    if (!table) return fail(40440, '数据表不存在');
    const makers: Record<string, () => unknown> = {
      string: () => `样例_${Math.random().toString(36).slice(2, 6)}`,
      integer: () => Math.floor(Math.random() * 1000),
      number: () => Math.round(Math.random() * 10000) / 100,
      boolean: () => Math.random() > 0.5,
      time: () => new Date().toISOString().slice(0, 10),
    };
    for (let i = 0; i < 3; i++) {
      const row: Record<string, unknown> = {};
      for (const f of table.fields) {
        row[f.name] = makers[f.type]();
      }
      table.rows.push(row);
    }
    table.updated_at = Date.now();
    return ok(table);
  }),

  http.post('/api/database/row/insert', async ({ request }) => {
    const body = (await request.json()) as {
      database_id?: number;
      row?: Record<string, unknown>;
    };
    const table = findTable(Number(body.database_id));
    if (!table) return fail(40440, '数据表不存在');
    const row = body.row ?? {};
    for (const field of table.fields) {
      if (
        field.required &&
        (row[field.name] === undefined || row[field.name] === null)
      ) {
        return fail(40001, `必填字段 ${field.name} 缺失`);
      }
      if (
        row[field.name] !== undefined &&
        !checkType(row[field.name], field.type)
      ) {
        return fail(40001, `字段 ${field.name} 类型应为 ${field.type}`);
      }
    }
    table.rows.push(row);
    table.updated_at = Date.now();
    return ok(table);
  }),

  http.post('/api/database/row/update', async ({ request }) => {
    const body = (await request.json()) as {
      database_id?: number;
      row_index?: number;
      row?: Record<string, unknown>;
    };
    const table = findTable(Number(body.database_id));
    if (!table) return fail(40440, '数据表不存在');
    const idx = Number(body.row_index);
    if (idx < 0 || idx >= table.rows.length) return fail(40441, '行不存在');
    table.rows[idx] = body.row ?? table.rows[idx];
    table.updated_at = Date.now();
    return ok(table);
  }),

  http.post('/api/database/row/delete', async ({ request }) => {
    const body = (await request.json()) as {
      database_id?: number;
      row_index?: number;
    };
    const table = findTable(Number(body.database_id));
    if (!table) return fail(40440, '数据表不存在');
    const idx = Number(body.row_index);
    if (idx < 0 || idx >= table.rows.length) return fail(40441, '行不存在');
    table.rows.splice(idx, 1);
    table.updated_at = Date.now();
    return ok(table);
  }),
];
