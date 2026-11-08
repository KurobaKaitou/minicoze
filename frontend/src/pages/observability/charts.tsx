import { useState } from 'react';
import type { CostBucket } from '@/service/observability';
import { formatMicroUSD } from '@/utils/format';

/**
 * 观测页手写 SVG 图表（与轨迹面板同一套画法，不引图表库）。
 * 颜色全部走 --mc-* token，暗色模式自动跟随。
 */

const W = 760;
const H = 220;
const PAD_X = 48;
const PAD_Y = 26;

/** Y 轴刻度：入参是微美元；成本跨度可能极小，换算成美元后按量级取有效数字 */
function fmtAxis(uusd: number): string {
  if (uusd === 0) return '0';
  const usd = uusd / 1_000_000;
  if (usd >= 1) return `$${usd.toFixed(1)}`;
  if (usd >= 0.01) return `$${usd.toFixed(2)}`;
  if (usd >= 0.0001) return `$${usd.toFixed(4)}`;
  return `$${usd.toPrecision(1)}`;
}

/** 占比：>0 但 <1% 显示 <1%，别四舍五入成 0% */
function fmtShare(share: number): string {
  const pct = share * 100;
  if (pct > 0 && pct < 1) return '<1%';
  return `${Math.round(pct)}%`;
}

/**
 * 按天成本趋势：面积 + 折线 + 网格线 + Y 轴刻度 + 悬浮读数。
 * 悬浮层是一块透明 rect，把鼠标 x 映射回 viewBox 坐标找最近的数据点。
 */
export function TrendChart({ buckets }: { buckets: CostBucket[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const maxCost = Math.max(...buckets.map((b) => b.cost), 1);
  const stepX = buckets.length > 1 ? (W - PAD_X * 2) / (buckets.length - 1) : 0;
  const points = buckets.map((bucket, index) => ({
    x: PAD_X + index * stepX,
    y: H - PAD_Y - (bucket.cost / maxCost) * (H - PAD_Y * 2),
    bucket,
  }));

  const linePath = points.map((p) => `${p.x},${p.y}`).join(' ');
  const baseY = H - PAD_Y;
  const areaPath =
    points.length > 0
      ? `M ${PAD_X},${baseY} L ${points.map((p) => `${p.x},${p.y}`).join(' L ')} L ${points[points.length - 1].x},${baseY} Z`
      : '';
  const labelStep = Math.max(1, Math.ceil(buckets.length / 8));

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    if (buckets.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * W;
    const idx = stepX ? Math.round((vx - PAD_X) / stepX) : 0;
    setHoverIdx(Math.max(0, Math.min(buckets.length - 1, idx)));
  };

  const hovered = hoverIdx !== null ? points[hoverIdx] : null;
  /** 浮卡水平位置按百分比定位（svg 宽度自适应），靠边时收进来避免裁切 */
  const tipLeft = hovered
    ? Math.min(88, Math.max(12, (hovered.x / W) * 100))
    : 0;

  return (
    <div style={{ position: 'relative' }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: '100%', height: H, display: 'block' }}
      >
        {/* 网格线 + Y 轴刻度（0 / 1/3 / 2/3 / max 四档） */}
        {[0, 1 / 3, 2 / 3, 1].map((ratio) => {
          const y = baseY - ratio * (H - PAD_Y * 2);
          return (
            <g key={ratio}>
              <line
                x1={PAD_X}
                y1={y}
                x2={W - PAD_X}
                y2={y}
                stroke="var(--mc-border-weak)"
              />
              <text
                x={PAD_X - 6}
                y={y + 3}
                fontSize={10}
                textAnchor="end"
                fill="var(--mc-text-tertiary)"
              >
                {fmtAxis(maxCost * ratio)}
              </text>
            </g>
          );
        })}
        {/* 面积给一点量感，透明度低到不干扰扁平底色 */}
        {areaPath && (
          <path d={areaPath} fill="var(--mc-primary)" opacity={0.08} />
        )}
        <polyline
          fill="none"
          stroke="var(--mc-primary)"
          strokeWidth={2}
          points={linePath}
        />
        {points.map((p, index) => (
          <g key={p.bucket.key}>
            <circle
              cx={p.x}
              cy={p.y}
              r={hoverIdx === index ? 4 : 3}
              fill="var(--mc-primary)"
            />
            {index % labelStep === 0 && (
              <text
                x={p.x}
                y={baseY + 14}
                fontSize={10}
                textAnchor="middle"
                fill="var(--mc-text-tertiary)"
              >
                {p.bucket.key.slice(5)}
              </text>
            )}
          </g>
        ))}
        {/* 悬浮指引线：盖在数据点上方、捕获层下方 */}
        {hovered && (
          <line
            x1={hovered.x}
            y1={PAD_Y - 6}
            x2={hovered.x}
            y2={baseY}
            stroke="var(--mc-border-strong)"
            strokeDasharray="3 3"
          />
        )}
        <rect
          x={0}
          y={0}
          width={W}
          height={H}
          fill="transparent"
          onMouseMove={onMove}
          onMouseLeave={() => setHoverIdx(null)}
        />
      </svg>
      {hovered && (
        <div className="chart-tip" style={{ left: `${tipLeft}%`, top: 4 }}>
          <div style={{ fontWeight: 600, marginBottom: 2 }}>
            {hovered.bucket.key}
          </div>
          <div className="chart-tip-row">
            <span className="chart-tip-label">成本</span>
            <span>{formatMicroUSD(hovered.bucket.cost)}</span>
          </div>
          <div className="chart-tip-row">
            <span className="chart-tip-label">Run 数</span>
            <span>{hovered.bucket.runs}</span>
          </div>
          <div className="chart-tip-row">
            <span className="chart-tip-label">输入 / 输出</span>
            <span>
              {hovered.bucket.input_tokens} / {hovered.bucket.output_tokens}
            </span>
          </div>
          <div className="chart-tip-row">
            <span className="chart-tip-label">缓存</span>
            <span>{hovered.bucket.cache_read_tokens ?? '—'}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 按智能体 / 按模型排行：横向占比条，成本降序取前 8。
 * 所有成本都是 0（全部未定价）时按 run 数定条长——不然全是 0 宽的空条没有信息量。
 */
export function RankBars({ buckets }: { buckets: CostBucket[] }) {
  const sorted = [...buckets]
    .sort((a, b) => b.cost - a.cost || b.runs - a.runs)
    .slice(0, 8);
  const totalCost = sorted.reduce((sum, b) => sum + b.cost, 0);
  const totalRuns = sorted.reduce((sum, b) => sum + b.runs, 0);
  const byCost = totalCost > 0;
  const maxV = Math.max(...sorted.map((b) => (byCost ? b.cost : b.runs)), 1);

  return (
    <div className="rank-list">
      {sorted.map((bucket) => {
        const v = byCost ? bucket.cost : bucket.runs;
        const shareBase = byCost ? totalCost : totalRuns;
        const share = shareBase > 0 ? v / shareBase : 0;
        return (
          <div key={bucket.key} className="rank-row">
            <div className="rank-label" title={bucket.label || bucket.key}>
              {bucket.label || bucket.key || '—'}
            </div>
            <div className="rank-track">
              <div
                className="rank-fill"
                style={{ width: `${Math.max((v / maxV) * 100, 0)}%` }}
              />
            </div>
            <div className="rank-value">
              {bucket.cost > 0 ? (
                formatMicroUSD(bucket.cost)
              ) : (
                <span style={{ color: 'var(--mc-text-tertiary)' }}>未定价</span>
              )}
            </div>
            <div className="rank-runs">{bucket.runs} run</div>
            <div className="rank-share">{fmtShare(share)}</div>
          </div>
        );
      })}
    </div>
  );
}
