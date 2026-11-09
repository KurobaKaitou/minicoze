import type { EvalDatasetMode, EvalResult, EvalRun } from '@/service/eval';
import type { StatusTone } from '@/service/types';

/**
 * 评测的两种模式与两套指标。
 *
 * 业界把 RAG 评测分两层，本项目把「检索层」作为数据集的一种类型而不是页面的一种模式：
 *   1 对话评测：端到端跑 agent version → pass rate / 均分 / 成本 / 耗时
 *   2 检索评测：只跑召回（不调 LLM）→ hit@k / MRR@k / recall@k / nDCG@k
 *
 * 纪律：检索指标的标签必须带 k（hit@5 而不是「命中率」），k 随 run 冻结。
 */

export const MODE_META: Record<
  EvalDatasetMode,
  { label: string; tone: StatusTone; hint: string }
> = {
  1: {
    label: '对话',
    tone: 'info',
    hint: '端到端：跑智能体版本，判分看回答',
  },
  2: {
    label: '检索',
    tone: 'teal',
    hint: '检索层：只跑召回，算 hit@k / MRR@k / recall@k / nDCG@k',
  },
};

/** 后端缺省 mode 视为对话评测（老数据语义不变） */
export function modeOf(mode?: number | null): EvalDatasetMode {
  return mode === 2 ? 2 : 1;
}

/** 0~1 的比例 → 百分比文本；undefined / null 一律「—」，不伪造 0 */
export function fmtRate(value?: number | null, digits = 1): string {
  if (value === undefined || value === null) return '—';
  return `${(value * 100).toFixed(digits)}%`;
}

/** 指标列定义（实验表、对比矩阵、报告指标带共用一套） */
export interface MetricDef {
  key: string;
  label: string;
  hint: string;
  /** 正数是否代表变好（成本 / 耗时用 false） */
  improveGood: boolean;
}

export function metricsOf(mode: EvalDatasetMode, k = 5): MetricDef[] {
  if (mode === 2) {
    return [
      {
        key: 'hit_at_k',
        label: `hit@${k}`,
        hint: `top-${k} 内命中至少一个相关切片的用例占比`,
        improveGood: true,
      },
      {
        key: 'mrr_at_k',
        label: `MRR@${k}`,
        hint: '首个相关切片名次的倒数均值，未命中记 0',
        improveGood: true,
      },
      {
        key: 'recall_at_k',
        label: `recall@${k}`,
        hint: `标注的相关切片里，被 top-${k} 召回的比例`,
        improveGood: true,
      },
      {
        key: 'ndcg_at_k',
        label: `nDCG@${k}`,
        hint: '分级增益（0 无关 / 1 相关 / 2 高度相关）折算的排序质量',
        improveGood: true,
      },
    ];
  }
  return [
    {
      key: 'pass_rate',
      label: 'pass rate',
      hint: '通过用例 / 执行用例',
      improveGood: true,
    },
    {
      key: 'avg_score',
      label: '均分',
      hint: '各判分器均分的用例均值',
      improveGood: true,
    },
  ];
}

/** 从 run 上取某个指标值（0~1） */
export function metricValueOf(run: EvalRun, key: string): number | undefined {
  switch (key) {
    case 'pass_rate':
      return run.pass_rate;
    case 'avg_score':
      // 均分是 0~100，这里换算成 0~1 以共用百分比格式化
      return run.avg_score === undefined ? undefined : run.avg_score / 100;
    case 'hit_at_k':
      return run.hit_at_k;
    case 'mrr_at_k':
      return run.mrr_at_k;
    case 'recall_at_k':
      return run.recall_at_k;
    case 'ndcg_at_k':
      return run.ndcg_at_k;
    default:
      return undefined;
  }
}

/** run 的 k：检索 run 用冻结值，对话 run 无 k */
export function kOf(run?: EvalRun | null): number {
  return run?.metric_k && run.metric_k > 0 ? run.metric_k : 5;
}

// ---------------- 名次热力（矩阵里唯一允许的彩色表达） ----------------

export type RankTone =
  'rank-1' | 'rank-near' | 'rank-far' | 'rank-miss' | 'rank-none';

/** 名次 → 热力档位：1 实底品牌色，2~3 浅底，其余中性，未命中留空 */
export function rankToneOf(rank?: number | null): RankTone {
  if (rank === undefined || rank === null) return 'rank-none';
  if (rank <= 0) return 'rank-miss';
  if (rank === 1) return 'rank-1';
  if (rank <= 3) return 'rank-near';
  return 'rank-far';
}

export const RANK_TEXT: Record<RankTone, string> = {
  'rank-1': '1',
  'rank-near': '#',
  'rank-far': '·',
  'rank-miss': '—',
  'rank-none': '未标注',
};

/** chunk 标注相关度 → 文案（详情抽屉与对比矩阵的行内命中对照共用） */
export const GRADE_META: Record<
  number,
  { label: string; tone: 'success' | 'info' | 'neutral' }
> = {
  2: { label: '高度相关', tone: 'success' },
  1: { label: '相关', tone: 'info' },
  0: { label: '无关', tone: 'neutral' },
};

/** 单条结果的展示文本：检索看名次，对话看状态 + 分数 */
export function resultHeadline(
  result: EvalResult | undefined,
  mode: EvalDatasetMode,
): string {
  if (!result) return '未执行';
  if (mode === 2) {
    if (result.hit_rank === undefined) return '未标注';
    return result.hit_rank > 0 ? `#${result.hit_rank}` : '未命中';
  }
  return String(result.score);
}
