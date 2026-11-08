import type {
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
 * M2 阶段不评分：status=passed + score=0 + reason 带 scoring pending。
 * 这是「评分器还没接」的明确信号，展示成中性的「待评分」，
 * 不能渲染成 0 分的失败假象（评测纪律，见 ROADMAP 阶段 8）。
 */
export function isScoringPending(result: EvalResult): boolean {
  return (
    result.status === 1 &&
    result.score === 0 &&
    !!result.reason &&
    result.reason.includes('scoring pending')
  );
}
