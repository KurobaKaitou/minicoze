/**
 * 时间概览的时间轴（甘特）投影。
 *
 * 为什么需要一层投影：调试是「上午问一句、下午问一句」，两轮之间可能隔着几小时。
 * 直接按真实时间线性投影，每轮那几个小时的活动会被压成亚像素
 * （实测三轮共 8 秒活动、时间域跨 5 小时 11 分 → 每块 0.2px），
 * 第二轮开始时间概览就整片失效。
 *
 * 所以这里把轴拆成一段段「块」：
 *   - 有活动的时间段 → 按真实毫秒等比占宽（轮内节奏、跨轮时长都还可比）
 *   - 超过阈值的空闲   → 折成固定窄宽，画成断点，真实间隔由悬停提示给出
 *   - 阈值以内的间隔   → 仍按真实时间占位，避免把短间隔放大成假的长空闲
 *
 * 组件只拿两个方向映射用：weightAt（时间戳 → 轴位置）和 tsAtWeight（反解，框选用）。
 */

/** 空闲压缩阈值：两段活动之间超过它的间隔不再按真实时间占位 */
const IDLE_GAP_MS = 30_000;
/** 每段被压缩的空闲在轴上占的宽度（%） */
const IDLE_GAP_PCT = 3;

/** 时间轴的一段：要么是真实活动段，要么是被压缩的空闲 */
interface AxisBlock {
  from: number;
  to: number;
  /** 在轴上的权重（块宽） */
  weight: number;
  /** 被压缩过的空闲（要画断点标记） */
  idle: boolean;
}

export interface Axis {
  blocks: AxisBlock[];
  /** 可见窗口左界（权重坐标） */
  winFrom: number;
  /** 可见窗口宽度（权重坐标）；zoom = 1 时就是整条轴 */
  winSpan: number;
  /** 被压缩的空闲段数（用于给用户一句说明） */
  idleCount: number;
}

/**
 * 由「有活动」的时间区间构造时间轴。
 *
 * 区间先合并：轴只关心「哪些时刻有东西在跑」，
 * 重叠的记录（例如一轮请求里嵌套的工具调用）不该重复占宽。
 */
export function buildAxis(
  intervals: { from: number; to: number }[],
  zoom: number,
): Axis | null {
  if (intervals.length === 0) return null;

  const sorted = [...intervals].sort((a, b) => a.from - b.from);
  const merged: { from: number; to: number }[] = [];
  for (const iv of sorted) {
    const last = merged[merged.length - 1];
    if (last && iv.from <= last.to) last.to = Math.max(last.to, iv.to);
    else merged.push({ ...iv });
  }

  // 活动段与间隔交替排布；只有长间隔才压缩
  const raw: { from: number; to: number; idle: boolean }[] = [];
  merged.forEach((iv, i) => {
    if (i > 0) {
      const prevEnd = merged[i - 1].to;
      if (iv.from > prevEnd) {
        raw.push({
          from: prevEnd,
          to: iv.from,
          idle: iv.from - prevEnd > IDLE_GAP_MS,
        });
      }
    }
    raw.push({ from: iv.from, to: iv.to, idle: false });
  });

  // 被压缩的空闲各占固定权重，剩下的权重按真实毫秒等比分配。
  // 下限 0.5 是保险：空闲段极多时也要给真实时间留出可读的宽度。
  const idleWeight = IDLE_GAP_PCT / 100;
  const idleCount = raw.filter((b) => b.idle).length;
  const freeWeight = Math.max(0.5, 1 - idleCount * idleWeight);
  const perMs =
    freeWeight /
    Math.max(
      raw.reduce((sum, b) => sum + (b.idle ? 0 : Math.max(b.to - b.from, 1)), 0),
      1,
    );

  const blocks: AxisBlock[] = raw.map((b) => ({
    ...b,
    weight: b.idle ? idleWeight : Math.max(b.to - b.from, 1) * perMs,
  }));

  const total = blocks.reduce((sum, b) => sum + b.weight, 0);
  const winSpan = total / Math.max(zoom, 1);
  return { blocks, winFrom: (total - winSpan) / 2, winSpan, idleCount };
}

/**
 * 时间戳 → 轴权重。
 * 落在轴之前/之后的时刻夹到首尾（拖动框选时会用到边界值）。
 */
export function weightAt(axis: Axis, ts: number): number {
  let acc = 0;
  for (const b of axis.blocks) {
    if (ts >= b.to) {
      acc += b.weight;
      continue;
    }
    if (ts <= b.from) return acc;
    const ratio = (ts - b.from) / Math.max(b.to - b.from, 1);
    return acc + ratio * b.weight;
  }
  return acc;
}

/** 轴权重 → 时间戳（框选的逆映射） */
export function tsAtWeight(axis: Axis, w: number): number {
  let acc = 0;
  for (const b of axis.blocks) {
    if (w <= acc + b.weight) {
      const ratio = b.weight > 0 ? (w - acc) / b.weight : 0;
      const clamped = Math.min(1, Math.max(0, ratio));
      return b.from + clamped * (b.to - b.from);
    }
    acc += b.weight;
  }
  const last = axis.blocks[axis.blocks.length - 1];
  return last ? last.to : 0;
}
