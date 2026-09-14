import { useEffect, useMemo, useState } from 'react';
import { TrajectoryLedger } from './TrajectoryLedger';
import { TrajectoryTimeline } from './TrajectoryTimeline';
import { TrajectoryInspector } from './TrajectoryInspector';
import { TrajectoryToolbar } from './TrajectoryToolbar';
import type { TrajectoryRecord, TrajectoryTurn } from './types';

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
}: {
  turns: TrajectoryTurn[];
  onClose: () => void;
  /** 服务端轨迹加载中 */
  loading?: boolean;
  /** 服务端轨迹加载失败原因 */
  error?: string | null;
}) {
  const [keyword, setKeyword] = useState('');
  const [collapsedTurns, setCollapsedTurns] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<{
    turn: TrajectoryTurn;
    record: TrajectoryRecord;
  } | null>(null);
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

  // 选中记录后若被搜索/折叠隐藏，检查器保持打开（对齐 harness：选择不随过滤失效）
  const selectedVisible = selected !== null;

  return (
    <div className="traj-panel">
      <div className="traj-panel-head">
        <span className="traj-panel-title">调用轨迹</span>
        <button
          type="button"
          className="traj-panel-back"
          onClick={onClose}
          aria-label="返回对话"
        >
          返回对话
        </button>
      </div>

      <TrajectoryToolbar
        turnCount={turns.length}
        callCount={callCount}
        allTurnsCollapsed={allTurnsCollapsed}
        onToggleTurns={toggleAllTurns}
        keyword={keyword}
        onKeywordChange={setKeyword}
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
            onSelect={(record) => {
              if (record === null) {
                setSelected(null);
                return;
              }
              const turn = turns.find((t) =>
                t.records.some(
                  (r) =>
                    r.id === record.id ||
                    (r.children ?? []).some((c) => c.id === record.id),
                ),
              );
              setSelected(turn ? { turn, record } : null);
            }}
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
            onClose={() => setSelected(null)}
          />
        )}
      </div>
    </div>
  );
}

export default TrajectoryPanel;
