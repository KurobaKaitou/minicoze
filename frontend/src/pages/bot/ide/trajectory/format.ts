/** 轨迹视图的展示格式化（对齐 harness 的紧凑口径） */

/** 时长：1234ms → 1.23s；<1s 保留毫秒；跨小时用 h（时间轴的空闲间隔会到几小时） */
export function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(s < 10 ? 2 : 1)}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${Math.round(s - m * 60)}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m - h * 60}m`;
}

/** 时刻：HH:MM:SS.mmm（时间概览的精确读数） */
export function formatClock(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** token：128000 → 128K；未上报 → 占位符 */
export function formatTokens(value: number | null | undefined): string {
  if (value == null) return '—';
  if (value < 1000) return String(value);
  const scaled = value / 1000;
  const text =
    scaled >= 100 ? String(Math.round(scaled)) : String(Math.round(scaled * 10) / 10);
  return `${text}K`;
}

/**
 * 成本（微美元 → 美元展示）。
 * > 0 但 < $0.0001 显示「<$0.0001」，避免被读成没花钱。
 */
export function formatUSD(microUsd: number | null | undefined): string {
  if (microUsd == null) return '—';
  const usd = microUsd / 1_000_000;
  if (microUsd > 0 && usd < 0.0001) return '<$0.0001';
  return `$${usd.toFixed(4)}`;
}

/** 吞吐：tokens / 秒 */
export function formatThroughput(
  tokens: number | null | undefined,
  ms: number | null | undefined,
): string {
  if (tokens == null || ms == null || ms <= 0) return '—';
  return `${(tokens / (ms / 1000)).toFixed(1)} tok/s`;
}

/** 单行摘要：把多行文本压成一行并截断 */
export function toSummary(text: string, max = 160): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= max) return oneLine;
  return `${oneLine.slice(0, max)}…`;
}
