import { useEffect, useMemo, useState } from 'react';
import { TrajectoryLedger } from './TrajectoryLedger';
import { TrajectoryTimeline } from './TrajectoryTimeline';
import { TrajectoryInspector } from './TrajectoryInspector';
import { TrajectoryToolbar } from './TrajectoryToolbar';
import type { TrajectoryRecord, TrajectoryTurn } from './types';
// 轨迹样式随组件从 chat.css 迁入：不再依赖任何页面级样式表
import './trajectory.css';
/** 选中记录只存 id，渲染时从最新的 turns 现查（含子记录），避免快照与数据脱节 */
function findSelectedRecord(
  turns: TrajectoryTurn[],
  id: string | null,
): { turn: TrajectoryTurn; record: TrajectoryRecord } | null {
  if (id === null) return null;
  for (const turn of turns) {
    for (const record of turn.records) {
      if (record.id === id) return { turn, record };
      const child = (record.children ?? []).find((c) => c.id === id);
      if (child) return { turn, record: child };
    }
  }
  return null;
}

/**
 * 调用轨迹视图（对齐 deepseek-harness 的 Trajectory 标签页）：
 *
 *   ┌ 工具栏：轮次折叠 · 调用数 · 搜索 ──────────────┐
 *   ├ 时间概览：四条泳道，拖动框选 / 滚轮缩放 / 右键清除 ┤
 *   ├ 事件台账：按轮次分组的记录表 ─────────┬ 检查器 ┤
 *
 * 作为对话页的一个「视图」与对话并列（对齐 harness 的 conversation.view 环），
 * 不再是一个浮层侧栏。
 */
export function TrajectoryPanel({
  turns,
  onClose,
  loading = false,
  error = null,
  embedded = false,
}: {
  turns: TrajectoryTurn[];
  /** 非嵌入模式下的「返回对话」；嵌入时由外层提供关闭入口 */
  onClose?: () => void;
  /** 服务端轨迹加载中 */
  loading?: boolean;
  /** 服务端轨迹加载失败原因 */
  error?: string | null;
  /**
   * 嵌入模式：作为独立的一栏存在（IDE 里与对话并排）。
   * 此时不渲染自己的标题条 —— 外层已经有区域头，
   * 一个区域只留一条 chrome bar。
   */
  embedded?: boolean;
}) {
  const [keyword, setKeyword] = useState('');
  const [collapsedTurns, setCollapsedTurns] = useState<Set<number>>(new Set());
  /** 选中记录只存 id：存快照会在续跑/状态变化后与 turns 脱节 */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ from: number; to: number } | null>(
    null,
  );
  const [activeRecordId, setActiveRecordId] = useState<string | null>(null);
  /** 当前时刻：仅在存在进行中的记录时按 500ms 推进（渲染保持纯净） */
  const [nowTs, setNowTs] = useState(() => Date.now());

  const hasRunning = useMemo(
    () =>
      turns.some(
        (t) =>
          t.request.status === 'running' ||
          t.records.some((r) => r.status === 'running'),
      ),
    [turns],
  );

  useEffect(() => {
    if (!hasRunning) return;
    const timer = window.setInterval(() => setNowTs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [hasRunning]);

  /** 统计：工具/工作流调用数（不含子记录重复计数） */
  const callCount = useMemo(
    () =>
      turns.reduce(
        (sum, t) => sum + t.records.filter((r) => r.kind === 'tool').length,
        0,
      ),
    [turns],
  );

  /** 时间概览框选区间外的记录 id（台账里弱化） */
  const outsideIds = useMemo(() => {
    const set = new Set<string>();
    if (selection === null) return set;
    for (const t of turns) {
      for (const r of t.records) {
        const end = r.endedAt ?? r.startedAt;
        if (end < selection.from || r.startedAt > selection.to) set.add(r.id);
        for (const child of r.children ?? []) {
          const cEnd = child.endedAt ?? child.startedAt;
          if (cEnd < selection.from || child.startedAt > selection.to) {
            set.add(child.id);
          }
        }
      }
    }
    return set;
  }, [turns, selection]);

  const allTurnsCollapsed =
    turns.length > 0 && collapsedTurns.size === turns.length;

  const toggleAllTurns = () => {
    setCollapsedTurns(
      allTurnsCollapsed ? new Set() : new Set(turns.map((t) => t.turn)),
    );
  };

  const toggleTurn = (turn: number) => {
    setCollapsedTurns((prev) => {
      const next = new Set(prev);
      if (next.has(turn)) next.delete(turn);
      else next.add(turn);
      return next;
    });
  };

  /** 选中记录只存 id，渲染时从最新 turns 现查：续跑 / 状态变化都能跟着刷新 */
  const selected = findSelectedRecord(turns, selectedId);

  // 选中记录后若被搜索/折叠隐藏，检查器保持打开（对齐 harness：选择不随过滤失效）
  const selectedVisible = selected !== null;

  return (
    <div className={`traj-panel${embedded ? ' traj-panel-embedded' : ''}`}>
      {/* 嵌入模式下标题条由外层区域头承担，避免一个区域两条 chrome bar */}
      {!embedded && (
        <div className="traj-panel-head">
          <span className="traj-panel-title">调用轨迹</span>
          {onClose && (
            <button
              type="button"
              className="traj-panel-back"
              onClick={onClose}
              aria-label="返回对话"
            >
              返回对话
            </button>
          )}
        </div>
      )}
      <TrajectoryToolbar
        turnCount={turns.length}
        callCount={callCount}
        allTurnsCollapsed={allTurnsCollapsed}
        onToggleTurns={toggleAllTurns}
        keyword={keyword}
        onKeywordChange={setKeyword}
        showTitle={embedded}
      />

      <TrajectoryTimeline
        turns={turns}
        selection={selection}
        onSelectionChange={setSelection}
        activeRecordId={activeRecordId}
        onActiveRecordChange={setActiveRecordId}
        nowTs={nowTs}
      />

      <div className="traj-body">
        <div className="traj-table-pane">
          <TrajectoryLedger
            turns={turns}
            selectedId={selected?.record.id ?? null}
            onSelect={(record) => setSelectedId(record === null ? null : record.id)}
            outsideIds={outsideIds}
            activeRecordId={activeRecordId}
            onActiveRecordChange={setActiveRecordId}
            keyword={keyword}
            collapsedTurns={collapsedTurns}
            onToggleTurn={toggleTurn}
            loading={loading}
            error={error}
          />
        </div>

        {selectedVisible && selected && (
          <TrajectoryInspector
            turn={selected.turn}
            record={selected.record}
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
    </div>
  );
}

export default TrajectoryPanel;
