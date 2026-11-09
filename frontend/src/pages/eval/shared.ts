import type {
  EvalChangeKind,
  EvalResult,
  EvalResultStatus,
  EvalRunStatus,
} from '@/service/eval';
import type { StatusTone } from '@/service/types';

/**
 * 评测页两处共用的状态映射与格式化函数。
 * 状态展示统一走 <StatusTag>，这里只定义 label + 语义 tone。
 */

/** 1 pending / 2 running / 3 completed / 4 failed / 5 cancelled */
export const RUN_STATUS: Record<
  EvalRunStatus,
  { label: string; tone: StatusTone }
> = {
  1: { label: '排队中', tone: 'neutral' },
  2: { label: '跑测中', tone: 'info' },
  3: { label: '已完成', tone: 'success' },
  4: { label: '失败', tone: 'error' },
  5: { label: '已取消', tone: 'warning' },
};

/** 1 passed / 2 failed / 3 error / 4 skipped */
export const RESULT_STATUS: Record<
  EvalResultStatus,
  { label: string; tone: StatusTone }
> = {
  1: { label: '通过', tone: 'success' },
  2: { label: '未通过', tone: 'error' },
  3: { label: '出错', tone: 'warning' },
  4: { label: '跳过', tone: 'neutral' },
};

export function fmtPercent(value?: number | null): string {
  if (value === undefined || value === null) return '—';
  return `${(value * 100).toFixed(1)}%`;
}

export function fmtDuration(ms?: number): string {
  if (!ms || ms <= 0) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * 历史「待评分」行：M2 期不评分，写入 status=passed + score=0 + reason 带 scoring pending。
 * M3 起评分器已接入，这个判定现在只会命中 M2 时代的老 run ——
 * 仍要如实展示成中性的「待评分」，不能渲染成 0 分的失败假象（评测纪律，见 ROADMAP 阶段 8）。
 */
export function isScoringPending(result: EvalResult): boolean {
  return (
    result.status === 1 &&
    result.score === 0 &&
    !!result.reason &&
    result.reason.includes('scoring pending')
  );
}

// ---------------- M4：报告与对比 ----------------

/**
 * 用例级变化六分类（后端 change 字段）。
 * tone 纪律（见 service/types.ts）：一行里彩色标签 ≤ 2 —— 对比表里状态用圆点、
 * 变化这一列才用浅底标签。
 */
export const CHANGE_META: Record<
  EvalChangeKind,
  { label: string; tone: StatusTone; hint: string }
> = {
  1: { label: '双过', tone: 'success', hint: '两次都通过' },
  2: { label: '转好', tone: 'success', hint: '基线未过、对比通过' },
  3: { label: '转坏', tone: 'error', hint: '基线通过、对比未过' },
  4: { label: '双未过', tone: 'neutral', hint: '两次都未通过' },
  5: { label: '仅基线', tone: 'neutral', hint: '本次未执行：用例被禁用或删除' },
  6: { label: '仅对比', tone: 'info', hint: '基线那次未执行：用例后加的' },
};

/** 对比表筛选：单边缺失（仅基线 / 仅对比）合并成一组看 */
export type ChangeFilter =
  'all' | 'regressed' | 'improved' | 'both_failed' | 'single';

export const CHANGE_FILTER_OPTIONS: { value: ChangeFilter; label: string }[] = [
  { value: 'all', label: '全部用例' },
  { value: 'regressed', label: '只看转坏' },
  { value: 'improved', label: '只看转好' },
  { value: 'both_failed', label: '只看双未过' },
  { value: 'single', label: '只看单边缺失' },
];

export function matchesChangeFilter(
  change: EvalChangeKind,
  filter: ChangeFilter,
): boolean {
  switch (filter) {
    case 'regressed':
      return change === 3;
    case 'improved':
      return change === 2;
    case 'both_failed':
      return change === 4;
    case 'single':
      return change === 5 || change === 6;
    default:
      return true;
  }
}

/**
 * 带符号的差值文本。0 / 空值都归为「—」——不制造「变了 0」的噪音。
 * 单位由调用方拼在 suffix 里（如 '%'）。
 */
export function fmtDelta(
  value: number | null | undefined,
  digits = 1,
  suffix = '',
): string {
  if (value === undefined || value === null || value === 0) return '—';
  return `${value > 0 ? '+' : '-'}${Math.abs(value).toFixed(digits)}${suffix}`;
}

/**
 * 差值语义色：improveGood=true 时正数是好（pass rate / 均分，绿色），
 * =false 时正数是差（成本 / 耗时，红色）。0 与空值不染色。
 */
export function deltaColor(
  value: number | null | undefined,
  improveGood = true,
): string | undefined {
  if (!value) return undefined;
  const better = improveGood ? value > 0 : value < 0;
  return better ? 'var(--mc-success)' : 'var(--mc-error)';
}
