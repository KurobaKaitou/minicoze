import { useMemo } from 'react';
import { Empty, Spin } from 'antd';
import { KIND_META } from './types';
import { formatDuration, formatTokens, formatUSD } from './format';
import { TrajectorySpans } from './TrajectorySpans';
import type { TrajectoryRecord, TrajectoryTurn } from './types';

/**
 * 事件台账：按轮次分组的记录表（对齐 harness 的 TrajectoryTable）。
 * 列为「事件 / 内容 / 时间」；轮次之间插入分隔行，选中行打开右侧检查器。
 */

interface Row {
  type: 'turn' | 'record';
  key: string;
  turn: TrajectoryTurn;
  record?: TrajectoryRecord;
  /** 子记录缩进层级 */
  depth?: number;
}

interface Props {
  turns: TrajectoryTurn[];
  selectedId: string | null;
  onSelect: (record: TrajectoryRecord | null) => void;
  /** 时间概览框选的区间：区间外的记录弱化 */
  outsideIds: Set<string>;
  activeRecordId: string | null;
  onActiveRecordChange: (id: string | null) => void;
  /** 搜索关键字（匹配摘要） */
  keyword: string;
  /** 折叠的轮次 */
  collapsedTurns: Set<number>;
  onToggleTurn: (turn: number) => void;
  /** 服务端轨迹加载中（空态显示转圈而不是「没有记录」） */
  loading?: boolean;
  /** 服务端轨迹加载失败原因 */
  error?: string | null;
}

export function TrajectoryLedger({
  turns,
  selectedId,
  onSelect,
  outsideIds,
  activeRecordId,
  onActiveRecordChange,
  keyword,
  collapsedTurns,
  onToggleTurn,
  loading = false,
  error = null,
}: Props) {
  const rows = useMemo<Row[]>(() => {
    const list: Row[] = [];
    const kw = keyword.trim().toLowerCase();
    for (const turn of turns) {
      const matched = kw
        ? turn.records.filter((r) => r.summary.toLowerCase().includes(kw))
        : turn.records;
      // 搜索时空轮次不展示
      if (kw && matched.length === 0) continue;
      list.push({
        type: 'turn',
        key: `turn-${turn.runId ?? turn.turn}`,
        turn,
      });
      if (collapsedTurns.has(turn.turn)) continue;
      for (const record of matched) {
        list.push({
          type: 'record',
          key: record.id,
          turn,
          record,
          depth: 0,
        });
        for (const child of record.children ?? []) {
          list.push({
            type: 'record',
            key: child.id,
            turn,
            record: child,
            depth: 1,
          });
        }
      }
    }
    return list;
  }, [turns, keyword, collapsedTurns]);

  if (turns.length === 0) {
    return (
      <div className="traj-ledger-empty">
        {loading ? (
          <Spin size="small" />
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              error ?? '还没有调用记录，发送一条消息后这里会记录完整的执行过程'
            }
          />
        )}
      </div>
    );
  }

  return (
    <table className="traj-ledger">
      <thead>
        <tr>
          <th className="traj-col-event">事件</th>
          <th className="traj-col-content">内容</th>
          <th className="traj-col-time">时间</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          if (row.type === 'turn') {
            const collapsed = collapsedTurns.has(row.turn.turn);
            const t = row.turn;
            return (
              <tr
                key={row.key}
                className="traj-turn-row"
                onClick={() => onToggleTurn(t.turn)}
              >
                <td colSpan={3}>
                  <div className="traj-turn-line">
                    <span className="traj-turn-caret">{collapsed ? '▸' : '▾'}</span>
                    <span className="traj-turn-label">第 {t.turn} 轮</span>
                    <span className="traj-turn-meta">
                      {t.model?.name || '未知模型'}
                      {t.model && t.model.contextWindow > 0 &&
                        ` · 上下文 ${formatTokens(t.model.contextWindow)}`}
                      {t.context &&
                        t.context.messageCount > 0 &&
                        ` · 携带 ${t.context.messageCount} 条历史`}
                      {t.request.ttftMs !== undefined &&
                        ` · 首 token ${formatDuration(t.request.ttftMs)}`}
                      {t.request.endedAt != null &&
                        ` · 总时长 ${formatDuration(
                          t.request.endedAt - t.request.startedAt,
                        )}`}
                      {t.cost !== undefined &&
                        t.cost > 0 &&
                        ` · 成本 ${formatUSD(t.cost)}`}
                      {t.request.status === 'running' && ' · 进行中'}
                      {t.request.status === 'error' && ' · 失败'}
                    </span>
                  </div>
                  <TrajectorySpans runId={t.runId} />
                </td>
              </tr>
            );
          }

          const r = row.record!;
          // 服务端可能下发 KIND_META 里还没有的新事件类型：直接取会拿到 undefined，
          // 后面渲染 meta.tone / meta.label 就整块崩掉
          const meta =
            (KIND_META as Record<string, { label: string; tone: string } | undefined>)[r.kind] ?? {
              label: r.kind,
              tone: 'neutral',
            };
          const selected = selectedId === r.id;
          const classes = [
            'traj-record-row',
            selected ? 'selected' : '',
            outsideIds.has(r.id) ? 'outside' : '',
            activeRecordId === r.id ? 'current' : '',
            r.status === 'running' ? 'running' : '',
            r.status === 'error' ? 'failed' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <tr
              key={row.key}
              className={classes}
              data-kind={r.kind}
              onClick={() => onSelect(selected ? null : r)}
              onMouseEnter={() => onActiveRecordChange(r.id)}
              onMouseLeave={() => onActiveRecordChange(null)}
            >
              <td className="traj-col-event">
                <span
                  className={`traj-kind-tag traj-tone-${meta.tone}`}
                  title={meta.label}
                >
                  {meta.label}
                </span>
              </td>
              <td className="traj-col-content">
                <span
                  className="traj-content-text"
                  style={row.depth ? { paddingLeft: row.depth * 14 } : undefined}
                >
                  {r.status === 'running' && <span className="traj-dot" />}
                  {r.summary || '—'}
                </span>
              </td>
              <td className="traj-col-time">
                {r.endedAt == null ? '进行中' : formatDuration(r.endedAt - r.startedAt)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export default TrajectoryLedger;
