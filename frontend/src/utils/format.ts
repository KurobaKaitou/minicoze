/** 时间戳 → 人性化展示 */
export function formatTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return `今天 ${hm}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `昨天 ${hm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}

/** token 数量展示：128000 → 128K */
export function formatTokens(n: number): string {
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(n);
}

/**
 * 微美元 → 美元展示（run_record.cost / eval_result.cost 的口径，1e-6 USD）。
 * 小于 $0.0001 不显示成 $0.0000，避免被误读成未定价。
 */
export function formatMicroUSD(uusd: number): string {
  const usd = uusd / 1_000_000;
  if (uusd > 0 && usd < 0.0001) return '< $0.0001';
  return `$${usd.toFixed(4)}`;
}

/** 生成本地唯一 ID（消息/会话用，非业务主键） */
export function genId(): string {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}
