import { get } from './http';

/** 成本聚合桶：cost 单位是**微美元**（1e-6 USD） */
export interface CostBucket {
  key: string;
  label?: string;
  runs: number;
  input_tokens: number;
  output_tokens: number;
  /** 命中前缀缓存的输入 token（已含在 input_tokens 里） */
  cache_read_tokens?: number;
  cost: number;
}

export type CostGroupBy = 'day' | 'agent' | 'model';

export interface CostSummaryParams {
  space_id: string;
  from_ms?: number;
  to_ms?: number;
  group_by?: CostGroupBy;
}

export const observabilityApi = {
  /** 成本聚合：只统计已完成的 run；未定价的 run 成本计 0 */
  costSummary: (params: CostSummaryParams) => {
    const query = new URLSearchParams({ space_id: params.space_id });
    if (params.from_ms !== undefined) query.set('from_ms', String(params.from_ms));
    if (params.to_ms !== undefined) query.set('to_ms', String(params.to_ms));
    if (params.group_by) query.set('group_by', params.group_by);
    return get<CostBucket[]>(`/observability/cost/summary?${query.toString()}`);
  },
};
