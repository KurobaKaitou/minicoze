import { get, post } from './http';
import type { DatabaseTable, FieldType } from './types';

export const databaseApi = {
  // space_id 是雪花 ID（i64 的字符串形态），全链路按 string 传递，严禁 Number() 转换
  list: (spaceId: string) =>
    get<DatabaseTable[]>(`/database/list?space_id=${spaceId}`),
  detail: (databaseId: number) =>
    get<DatabaseTable>(`/database/detail?database_id=${databaseId}`),
  create: (payload: {
    space_id: string;
    name: string;
    description: string;
    fields: {
      name: string;
      type: FieldType;
      description: string;
      required: boolean;
    }[];
  }) => post<DatabaseTable>('/database/create', payload),
  remove: (databaseId: number) =>
    post<null>('/database/delete', { database_id: databaseId }),
  /** 一键生成 3 行模拟数据 */
  mockRows: (databaseId: number) =>
    post<DatabaseTable>('/database/mock-rows', { database_id: databaseId }),

  updateFields: (payload: {
    database_id: number;
    fields: DatabaseTable['fields'];
  }) => post<DatabaseTable>('/database/fields/update', payload),

  insertRow: (payload: { database_id: number; row: Record<string, unknown> }) =>
    post<DatabaseTable>('/database/row/insert', payload),
  updateRow: (payload: {
    database_id: number;
    row_index: number;
    row: Record<string, unknown>;
  }) => post<DatabaseTable>('/database/row/update', payload),
  deleteRow: (payload: { database_id: number; row_index: number }) =>
    post<DatabaseTable>('/database/row/delete', payload),
};
