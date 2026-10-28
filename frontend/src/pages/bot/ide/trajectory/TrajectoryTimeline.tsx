import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Tooltip } from 'antd';
import { buildAxis, tsAtWeight, weightAt } from './axis';
import { formatClock, formatDuration } from './format';
import { LANE_LABEL, TIMELINE_LANES, laneOf } from './types';
import type { TrajectoryTurn } from './types';

/**
 * 时间概览：把台账里每条记录的真实起止时间投影到时间轴上。
 * 对齐 deepseek-harness 的 TrajectoryTimeline：
 *   - 左侧四条泳道（用户 / 上下文 / 助手 / 工具）
 *   - 拖动框选区间 → 台账只聚焦该区间内活动的记录
 *   - 滚轮缩放时间域；右键清除选区
 *   - 进行中的记录只画起点标记，不虚构跨度
 *   - 轮次之间的长空闲折成断点（投影规则见 axis.ts），否则跨小时的轮次会被压没
 */

/** 泳道高度与上下留白（与 CSS 里的 --trajectory-span-lane 对应） */
const LANE_HEIGHT = 14;
const LANE_TOP = 7;

interface Props {
  turns: TrajectoryTurn[];
  /** 选中区间（unix ms）；null = 未框选 */
  selection: { from: number; to: number } | null;
  onSelectionChange: (next: { from: number; to: number } | null) => void;
  /** 悬停/选中的记录，用于与台账联动高亮 */
  activeRecordId: string | null;
  onActiveRecordChange: (id: string | null) => void;
  /**
   * 当前时刻（由父组件按需推进）。
   * 组件内不读 Date.now()：渲染必须是纯的，进行中的记录用它作为时间域右界。
   */
  nowTs: number;
}

interface Span {
  id: string;
  turn: number;
  lane: number;
  kind: string;
  startedAt: number;
  endedAt: number | null;
  status: string;
  label: string;
  title: string;
}

export function TrajectoryTimeline({
  turns,
  selection,
  onSelectionChange,
  activeRecordId,
  onActiveRecordChange,
  nowTs,
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  /** 悬停游标位置，以轨道百分比表示（避免渲染期读 ref） */
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const dragRef = useRef<{ startX: number; startMs: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  /**
   * 时间轴：把「有活动」的区间交给 axis.ts 做投影。
   * 轮次之间可能隔着几小时，线性投影会把活动压成亚像素，所以长空闲要折成断点。
   * 进行中的记录/请求用 nowTs 当右界，不虚构结束时刻。
   */
  const axis = useMemo(() => {
    const intervals: { from: number; to: number }[] = [];
    for (const t of turns) {
      intervals.push({
        from: t.request.startedAt,
        to: t.request.endedAt ?? nowTs,
      });
      for (const r of t.records) {
        intervals.push({ from: r.startedAt, to: r.endedAt ?? nowTs });
      }
    }
    return buildAxis(intervals, zoom);
  }, [turns, zoom, nowTs]);

  const spans = useMemo<Span[]>(() => {
    if (!axis) return [];
    const list: Span[] = [];
    for (const t of turns) {
      for (const r of t.records) {
        const lane = TIMELINE_LANES.indexOf(laneOf(r.kind));
        if (lane < 0) continue;
        list.push({
          id: r.id,
          turn: t.turn,
          lane,
          kind: r.kind,
          startedAt: r.startedAt,
          endedAt: r.endedAt ?? null,
          status: r.status,
          label: r.summary,
          title: `第 ${t.turn} 轮 · ${r.summary}`,
        });
      }
    }
    return list;
  }, [turns, axis]);

  const pct = useCallback(
    (ts: number) => {
      if (!axis) return 0;
      return ((weightAt(axis, ts) - axis.winFrom) / axis.winSpan) * 100;
    },
    [axis],
  );

  /** 像素 → 时间戳（轴上可能有被压缩的空闲，必须走逆映射） */
  const msAt = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el || !axis) return 0;
      const rect = el.getBoundingClientRect();
      const ratio = Math.min(
        1,
        Math.max(0, (clientX - rect.left) / rect.width),
      );
      return tsAtWeight(axis, axis.winFrom + ratio * axis.winSpan);
    },
    [axis],
  );

  // ---- 框选 ----
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const ms = msAt(e.clientX);
    dragRef.current = { startX: e.clientX, startMs: ms };
    setDragging(true);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const el = trackRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      setHoverPct(
        Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100)),
      );
    }
    const drag = dragRef.current;
    if (!drag) return;
    const ms = msAt(e.clientX);
    onSelectionChange({
      from: Math.min(drag.startMs, ms),
      to: Math.max(drag.startMs, ms),
    });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!drag) return;
    // 拖动距离过小视为点击 → 清除选区
    if (Math.abs(e.clientX - drag.startX) < 3) onSelectionChange(null);
  };

  // 滚轮缩放时间域。
  // React 把 wheel 挂成 passive 监听，onWheel 里 preventDefault 会报错，
  // 所以这里手动以 { passive: false } 注册原生监听。
  // 依赖必须跟着「轨道是否已渲染」走：首屏 turns 为空时 axis 为 null、轨道元素根本没挂载，
  // 用 [] 的话监听会永久缺失（等数据来了也不会重挂）。
  const hasTrack = axis !== null;
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const onWheelNative = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.min(64, Math.max(1, z * (e.deltaY < 0 ? 1.25 : 0.8))));
    };
    el.addEventListener('wheel', onWheelNative, { passive: false });
    return () => el.removeEventListener('wheel', onWheelNative);
  }, [hasTrack]);

  // 右键清除选区（并复位缩放）
  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    onSelectionChange(null);
    setZoom(1);
  };

  if (!axis) {
    return (
      <div className="traj-timeline">
        <div className="traj-timeline-plot">
          <div className="traj-timeline-empty">发送消息后生成时间概览</div>
        </div>
      </div>
    );
  }

  const selectionStyle =
    selection === null
      ? undefined
      : {
          left: `${pct(selection.from)}%`,
          width: `${Math.max(0, pct(selection.to) - pct(selection.from))}%`,
        };

  return (
    <div className="traj-timeline">
      <div className="traj-timeline-plot">
        <div className="traj-timeline-labels">
          {TIMELINE_LANES.map((lane) => (
            <span key={lane}>{LANE_LABEL[lane]}</span>
          ))}
        </div>
        <div
          className="traj-timeline-track"
          ref={trackRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={() => setHoverPct(null)}
          onContextMenu={onContextMenu}
          role="presentation"
        >
          {/* 轮次分隔线（key 用 runId 兜底，展示序号可能重排） */}
          {turns.map((t) => (
            <span
              key={t.runId ?? `turn-${t.turn}`}
              className="traj-timeline-turn-boundary"
              style={{ left: `${pct(t.request.startedAt)}%` }}
            />
          ))}

          {/* 被压缩的空闲：窄条 + 斜纹断点，悬停给出真实间隔 */}
          {axis.blocks.map((b) =>
            b.idle ? (
              <Tooltip
                key={`idle-${b.from}`}
                mouseEnterDelay={0.1}
                title={`空闲 ${formatDuration(b.to - b.from)}`}
              >
                <span
                  className="traj-timeline-idle"
                  style={{
                    left: `${pct(b.from)}%`,
                    width: `${Math.max(0, pct(b.to) - pct(b.from))}%`,
                  }}
                />
              </Tooltip>
            ) : null,
          )}

          {/* 记录色块 */}
          {spans.map((s) => {
            const left = pct(s.startedAt);
            const end = s.endedAt == null ? null : pct(s.endedAt);
            // 进行中：只画起点标记（2px），不虚构跨度
            const width = end == null ? 0 : Math.max(0, end - left);
            // 与选区无交集 → 台账里同步弱化
            const outside =
              selection !== null &&
              ((s.endedAt ?? s.startedAt) < selection.from ||
                s.startedAt > selection.to);
            const duration = s.endedAt == null ? null : s.endedAt - s.startedAt;
            return (
              <Tooltip
                key={s.id}
                mouseEnterDelay={0.5}
                title={
                  <span className="traj-timeline-tip">
                    <span className="traj-timeline-tip-name">{s.label}</span>
                    <span>
                      {formatClock(s.startedAt)}
                      {duration == null
                        ? ' · 进行中'
                        : ` · ${formatDuration(duration)}`}
                    </span>
                  </span>
                }
              >
                <span
                  className={[
                    'traj-timeline-span',
                    s.endedAt == null ? 'running' : '',
                    s.status === 'error' ? 'error' : '',
                    activeRecordId === s.id ? 'current' : '',
                    outside ? 'outside' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  data-lane={s.lane}
                  style={{
                    top: LANE_TOP + s.lane * LANE_HEIGHT,
                    left: `${left}%`,
                    width: end == null ? '2px' : `${width}%`,
                  }}
                  onMouseEnter={() => onActiveRecordChange(s.id)}
                  onMouseLeave={() => onActiveRecordChange(null)}
                />
              </Tooltip>
            );
          })}

          {/* 框选高亮 */}
          {selection !== null && (
            <span className="traj-timeline-selection" style={selectionStyle} />
          )}
          {/* 悬停游标 */}
          {hoverPct !== null && (
            <span
              className="traj-timeline-hover"
              style={{ left: `${hoverPct}%` }}
            />
          )}
        </div>
      </div>
      {/* 说明行：三件事互斥，只显示当前最相关的一条 */}
      <div className="traj-timeline-hint">
        {dragging
          ? '松开以聚焦该区间 · 右键清除'
          : zoom > 1
            ? `已放大 ${zoom.toFixed(1)}× · 右键复位`
            : axis.idleCount > 0
              ? `${axis.idleCount} 段空闲已压缩 · 悬停查看真实间隔`
              : ''}
      </div>
    </div>
  );
}

export default TrajectoryTimeline;
