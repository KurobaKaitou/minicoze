import type {
  EvalChangeKind,
  EvalDatasetMode,
  EvalResult,
  EvalResultStatus,
  EvalRun,
  EvalRunCompareCounts,
  EvalRunStatus,
} from '@/service/eval';
import type { StatusTone } from '@/service/types';
import { kOf } from './metrics';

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

/** 终态（3 completed / 4 failed / 5 cancelled）：结果不再增长，可加入对比 */
export function isTerminalRun(status: number): boolean {
  return status === 3 || status === 4 || status === 5;
}

/** 进行中（1 pending / 2 running）：结果还在增长，可取消；轮询只在该状态下开启 */
export function isActiveRun(status: number): boolean {
  return status === 1 || status === 2;
}

/** 实验的短标签：对话用版本号，检索用冻结的 k（表格、反馈条共用） */
export function runLabel(run: EvalRun, mode: EvalDatasetMode): string {
  return mode === 2 ? `检索 k=${kOf(run)}` : run.version;
}

export function fmtPercent(value?: number | null): string {
  if (value === undefined || value === null) return '—';
  return `${(value * 100).toFixed(1)}%`;
}

/** 时长人性化：820 ms / 18.2 秒 / 4 分 18 秒；空值一律「—」 */
export function fmtDuration(ms?: number): string {
  if (!ms || ms <= 0) return '—';
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} 秒`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes} 分 ${String(seconds).padStart(2, '0')} 秒`;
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
  | 'all'
  | 'regressed'
  | 'improved'
  | 'both_passed'
  | 'both_failed'
  | 'single';

/**
 * 筛选 chip：六分类收敛为五组，计数直接印在 chip 上（计数即筛选）。
 * 顺序把「转坏」排在最前——回归是对比里最需要先看到的事。
 */
export interface ChangeChipDef {
  value: ChangeFilter;
  label: string;
  /** 该组包含的六分类（用于从 counts 取数） */
  kinds: EvalChangeKind[];
}

export const CHANGE_CHIPS: ChangeChipDef[] = [
  { value: 'all', label: '全部', kinds: [1, 2, 3, 4, 5, 6] },
  { value: 'regressed', label: '转坏', kinds: [3] },
  { value: 'improved', label: '转好', kinds: [2] },
  { value: 'both_passed', label: '双过', kinds: [1] },
  { value: 'both_failed', label: '双未过', kinds: [4] },
  { value: 'single', label: '仅单边', kinds: [5, 6] },
];

/** 从对比 counts 里数出某组 chip 的用例数 */
export function countChanges(
  counts: EvalRunCompareCounts,
  kinds: EvalChangeKind[],
): number {
  const map: Record<EvalChangeKind, number> = {
    1: counts.both_passed,
    2: counts.improved,
    3: counts.regressed,
    4: counts.both_failed,
    5: counts.base_only,
    6: counts.target_only,
  };
  return kinds.reduce((sum, kind) => sum + (map[kind] ?? 0), 0);
}

export function matchesChangeFilter(
  change: EvalChangeKind,
  filter: ChangeFilter,
): boolean {
  switch (filter) {
    case 'regressed':
      return change === 3;
    case 'improved':
      return change === 2;
    case 'both_passed':
      return change === 1;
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
