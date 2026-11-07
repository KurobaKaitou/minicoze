import { get, post } from './http';

/** 人读的期望：写给人看，也给 judge 当参考要点 */
export interface EvalExpectation {
  keywords?: string[];
  must_not?: string[];
  points?: string[];
}

export type EvalScorerType = 'keyword' | 'regex' | 'json_schema' | 'llm_judge';

/** 机器判分器（M1 只做保存；M3 起真正执行） */
export interface EvalScorer {
  type: EvalScorerType;
  all?: string[];
  min_ratio?: number;
  pattern?: string;
  schema?: string;
  model_id?: string;
  threshold?: number;
  rubric?: string;
}

export interface EvalDataset {
  id: string;
  space_id: string;
  agent_id: string;
  name: string;
  description?: string;
  /** 列表接口回填的用例数 */
  case_count?: number;
  created_at: number;
  updated_at: number;
}

export interface EvalCase {
  id: string;
  dataset_id: string;
  input: string;
  expected?: EvalExpectation;
  scorers?: EvalScorer[];
  weight?: number;
  /** 1 = manual / 2 = feedback（点踩转用例） */
  source?: number;
  source_message_id?: string;
  enabled?: boolean;
  created_at: number;
  updated_at: number;
}

export interface EvalDatasetDraft {
  space_id: string;
  agent_id: string;
  name: string;
  description?: string;
}

export interface EvalCaseDraft {
  dataset_id: string;
  input: string;
  expected?: EvalExpectation;
  scorers?: EvalScorer[];
  weight?: number;
}

export const evalApi = {
  listDatasets: (spaceId: string, agentId?: string) => {
    const query = new URLSearchParams({ space_id: spaceId });
    if (agentId) query.set('agent_id', agentId);
    return get<EvalDataset[]>(`/eval/dataset/list?${query.toString()}`);
  },
  createDataset: (payload: EvalDatasetDraft) =>
    post<EvalDataset>('/eval/dataset/create', payload),
  updateDataset: (payload: { dataset_id: string; name?: string; description?: string }) =>
    post<EvalDataset>('/eval/dataset/update', payload),
  deleteDataset: (datasetId: string) =>
    post<null>('/eval/dataset/delete', { dataset_id: datasetId }),

  listCases: (datasetId: string, enabledOnly?: boolean) => {
    const query = new URLSearchParams({ dataset_id: datasetId });
    if (enabledOnly) query.set('enabled_only', 'true');
    return get<EvalCase[]>(`/eval/case/list?${query.toString()}`);
  },
  createCase: (payload: EvalCaseDraft) => post<EvalCase>('/eval/case/create', payload),
  updateCase: (payload: {
    case_id: string;
    input?: string;
    expected?: EvalExpectation;
    scorers?: EvalScorer[];
    weight?: number;
    enabled?: boolean;
  }) => post<EvalCase>('/eval/case/update', payload),
  deleteCase: (caseId: string) => post<null>('/eval/case/delete', { case_id: caseId }),
  /** 点踩消息一键转用例 */
  caseFromMessage: (messageId: string, datasetId: string) =>
    post<EvalCase>('/eval/case/from_message', {
      message_id: messageId,
      dataset_id: datasetId,
    }),
};

// ---------------- M2：评测运行 ----------------

/** 1 pending / 2 running / 3 completed / 4 failed / 5 cancelled */
export type EvalRunStatus = 1 | 2 | 3 | 4 | 5;

export interface EvalRun {
  id: string;
  dataset_id: string;
  agent_id: string;
  version_id: string;
  version: string;
  status: EvalRunStatus;
  judge_model_id?: string;
  case_total?: number;
  case_passed?: number;
  score_sum?: number;
  pass_rate?: number;
  avg_score?: number;
  started_at?: number;
  completed_at?: number;
  failed_reason?: string;
  created_at: number;
}

/** 1 passed / 2 failed / 3 error / 4 skipped */
export type EvalResultStatus = 1 | 2 | 3 | 4;

export interface EvalResult {
  id: string;
  run_id: string;
  case_id: string;
  case_input?: string;
  status: EvalResultStatus;
  score: number;
  reason?: string;
  output?: string;
  chat_run_id?: string;
  latency_ms?: number;
  cost?: number;
  created_at: number;
}

export interface EvalRunDetail {
  run: EvalRun;
  results: EvalResult[];
}

export interface EvalVersionInfo {
  version_id: string;
  agent_id: string;
  version: string;
  name?: string;
  version_desc?: string;
  online?: boolean;
  created_at: number;
}

export const evalRunApi = {
  listVersions: (agentId: string) =>
    get<EvalVersionInfo[]>(
      `/eval/version/list?agent_id=${encodeURIComponent(agentId)}`,
    ),
  createRun: (payload: { dataset_id: string; version_id: string; judge_model_id?: string }) =>
    post<EvalRun>('/eval/run/create', payload),
  listRuns: (datasetId: string, limit = 20) =>
    get<EvalRun[]>(
      `/eval/run/list?dataset_id=${encodeURIComponent(datasetId)}&limit=${limit}`,
    ),
  getRun: (runId: string) =>
    get<EvalRunDetail>(`/eval/run/detail?run_id=${encodeURIComponent(runId)}`),
  cancelRun: (runId: string) => post<EvalRun>('/eval/run/cancel', { run_id: runId }),
};
