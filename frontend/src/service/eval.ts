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
/** 评测目标：1 = 智能体（缺省，老数据语义不变）/ 2 = 工作流 */
export type EvalDatasetTarget = 1 | 2;

export const EVAL_TARGET = { AGENT: 1, WORKFLOW: 2 } as const;

export interface EvalDataset {
  id: string;
  space_id: string;
  agent_id: string;
  name: string;
  description?: string;
  /** 列表接口回填的用例数 */
  case_count?: number;
  /** 1 对话评测 / 2 检索评测（缺省 1，老数据语义不变） */
  mode?: EvalDatasetMode;
  /** mode=2：检索哪几个知识库 */
  knowledge_ids?: string[];
  /** mode=2 的检索参数（随 run 冻结） */
  retrieval?: EvalRetrievalConfig;
  /** 评测目标：1 = 智能体（缺省，向后兼容）/ 2 = 工作流 */
  target_type?: EvalDatasetTarget;
  /** target_type = 2 时评测哪个工作流 */
  workflow_id?: string;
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
  /** 检索评测的 chunk 级标注；空 = 未标注（不进 hit@k / MRR@k 分母） */
  labels?: EvalChunkLabel[];
  created_at: number;
  updated_at: number;
}

export interface EvalDatasetDraft {
  space_id: string;
  agent_id: string;
  name: string;
  description?: string;
  /** 1 对话评测 / 2 检索评测（缺省 1） */
  mode?: EvalDatasetMode;
  /** mode=2：检索哪几个知识库 */
  knowledge_ids?: string[];
  /** mode=2 的检索参数 */
  retrieval?: EvalRetrievalConfig;
  /** 评测目标：1 = 智能体（缺省）/ 2 = 工作流 */
  target_type?: EvalDatasetTarget;
  /** target_type = 2 必填：评测哪个工作流（只用它的已发布版本） */
  workflow_id?: string;
}

export interface EvalCaseDraft {
  dataset_id: string;
  input: string;
  expected?: EvalExpectation;
  scorers?: EvalScorer[];
  weight?: number;
  /** 检索评测的 chunk 级标注 */
  labels?: EvalChunkLabel[];
}

export const evalApi = {
  listDatasets: (spaceId: string, agentId?: string) => {
    const query = new URLSearchParams({ space_id: spaceId });
    if (agentId) query.set('agent_id', agentId);
    return get<EvalDataset[]>(`/eval/dataset/list?${query.toString()}`);
  },
  createDataset: (payload: EvalDatasetDraft) =>
    post<EvalDataset>('/eval/dataset/create', payload),
  updateDataset: (payload: {
    dataset_id: string;
    name?: string;
    description?: string;
    mode?: EvalDatasetMode;
    knowledge_ids?: string[];
    retrieval?: EvalRetrievalConfig;
  }) => post<EvalDataset>('/eval/dataset/update', payload),
  deleteDataset: (datasetId: string) =>
    post<null>('/eval/dataset/delete', { dataset_id: datasetId }),

  listCases: (datasetId: string, enabledOnly?: boolean) => {
    const query = new URLSearchParams({ dataset_id: datasetId });
    if (enabledOnly) query.set('enabled_only', 'true');
    return get<EvalCase[]>(`/eval/case/list?${query.toString()}`);
  },
  createCase: (payload: EvalCaseDraft) =>
    post<EvalCase>('/eval/case/create', payload),
  updateCase: (payload: {
    case_id: string;
    input?: string;
    expected?: EvalExpectation;
    scorers?: EvalScorer[];
    weight?: number;
    enabled?: boolean;
    /** 检索评测的 chunk 级标注；传 [] 表示清空 */
    labels?: EvalChunkLabel[];
  }) => post<EvalCase>('/eval/case/update', payload),
  deleteCase: (caseId: string) =>
    post<null>('/eval/case/delete', { case_id: caseId }),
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
  /** 1 对话评测 / 2 检索评测（缺省 1） */
  mode?: EvalDatasetMode;
  /** 本 run 冻结的指标截断 k（检索评测） */
  metric_k?: number;
  /** 检索指标（mode=2 才有），均为 0~1 */
  hit_at_k?: number;
  mrr_at_k?: number;
  recall_at_k?: number;
  ndcg_at_k?: number;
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
  /** 目标是工作流时，本次 case 的工作流执行 id（下钻节点时间线用） */
  workflow_execution_id?: string;
  latency_ms?: number;
  cost?: number;
  created_at: number;
  /** 检索评测：首个相关 chunk 的名次；0 = 未命中；缺省 = 未标注 / 不适用 */
  hit_rank?: number;
  /** 检索评测：该用例的 nDCG@k（0~1） */
  ndcg?: number;
  /** 检索评测：本用例命中的相关 chunk 数 / 标注的相关 chunk 数 */
  recall_hits?: number;
  recall_total?: number;
  /** 检索评测：top-k 命中快照（下钻用），名次由数组顺序表达 */
  retrieved?: EvalRetrievalHit[];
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

// ---------------- M4：报告与对比 ----------------

/** 对比的一侧：run 概览 + 由 eval_result 聚合的指标 */
export interface EvalRunCompareSide {
  run_id: string;
  version: string;
  status?: EvalRunStatus;
  case_total?: number;
  case_passed?: number;
  pass_rate?: number;
  avg_score?: number;
  /** 检索评测：本 run 冻结的指标截断 k */
  metric_k?: number;
  /** 检索指标（mode=2 才有），均为 0~1 */
  hit_at_k?: number;
  mrr_at_k?: number;
  recall_at_k?: number;
  ndcg_at_k?: number;
  /** 微美元：各 case cost 之和 */
  total_cost?: number;
  /** 各 case 耗时之和 */
  total_latency_ms?: number;
}

/** 差值一律 target - base：pass_rate / avg_score 正数更优；cost / latency 正数更贵更慢 */
export interface EvalRunCompareDelta {
  pass_rate_delta?: number;
  avg_score_delta?: number;
  cost_delta?: number;
  latency_delta_ms?: number;
}

/** 1 双过 / 2 转好 / 3 转坏 / 4 双未过 / 5 仅基线有 / 6 仅对比方有 */
export type EvalChangeKind = 1 | 2 | 3 | 4 | 5 | 6;

export interface EvalRunCompareCounts {
  improved: number;
  regressed: number;
  both_passed: number;
  both_failed: number;
  base_only: number;
  target_only: number;
}

export interface EvalRunCompareCase {
  case_id: string;
  case_input?: string;
  change: EvalChangeKind;
  /** target.score - base.score；单边缺失时缺省 */
  score_delta?: number;
  base?: EvalResult;
  target?: EvalResult;
}

export interface EvalRunCompare {
  base: EvalRunCompareSide;
  target: EvalRunCompareSide;
  delta: EvalRunCompareDelta;
  counts: EvalRunCompareCounts;
  cases: EvalRunCompareCase[];
}

export const evalRunApi = {
  listVersions: (agentId: string) =>
    get<EvalVersionInfo[]>(
      `/eval/version/list?agent_id=${encodeURIComponent(agentId)}`,
    ),
  createRun: (payload: {
    dataset_id: string;
    version_id: string;
    judge_model_id?: string;
  }) => post<EvalRun>('/eval/run/create', payload),
  listRuns: (datasetId: string, limit = 20) =>
    get<EvalRun[]>(
      `/eval/run/list?dataset_id=${encodeURIComponent(datasetId)}&limit=${limit}`,
    ),
  getRun: (runId: string) =>
    get<EvalRunDetail>(`/eval/run/detail?run_id=${encodeURIComponent(runId)}`),
  cancelRun: (runId: string) =>
    post<EvalRun>('/eval/run/cancel', { run_id: runId }),
  /** 两个 run 的逐 case diff：base = 较早的一次，target = 较晚的一次 */
  compareRuns: (baseRunId: string, targetRunId: string) => {
    const query = new URLSearchParams({
      base_run_id: baseRunId,
      target_run_id: targetRunId,
    });
    return get<EvalRunCompare>(`/eval/run/compare?${query.toString()}`);
  },
};

// ---------------- M5：检索层评测 ----------------

/** 1 对话评测（端到端） / 2 检索评测（RAG 层） */
export type EvalDatasetMode = 1 | 2;

/** 检索参数：随 run 冻结，改配置不改历史报告 */
export interface EvalRetrievalConfig {
  /** 检索深度，默认 10 */
  top_k?: number;
  /** 指标截断 k，默认 5 */
  k?: number;
  /** rrf / bm25 / dense / rerank；缺省 = rerank（与对话链路一致） */
  routes?: string[];
  min_rerank?: number;
  /** true = 命中该文档任一切片即算相关 */
  doc_level?: boolean;
}

/** chunk 级标注：0 无关 / 1 相关 / 2 高度相关 */
export interface EvalChunkLabel {
  slice_id: string;
  document_id?: string;
  grade?: number;
}

/** 单条检索命中（下钻用）；名次由数组顺序表达 */
export interface EvalRetrievalHit {
  slice_id: string;
  document_id?: string;
  score?: number;
  /** 该切片在用例标注里的相关度；-1 / undefined = 未标注 */
  grade?: number;
}

export const evalRetrievalApi = {
  /** 检索评测：不调 LLM，直接跑召回算 hit@k / MRR@k / recall@k / nDCG@k */
  createRun: (payload: {
    dataset_id: string;
    retrieval?: EvalRetrievalConfig;
  }) => post<EvalRun>('/eval/retrieval/run/create', payload),
};
