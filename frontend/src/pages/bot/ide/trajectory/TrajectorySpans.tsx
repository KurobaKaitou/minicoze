import { useRef, useState } from 'react';
import { conversationApi } from '@/service/conversation';
import type { TrajectorySpan } from '@/service/types';
import { formatClock, formatDuration, formatTokens } from './format';
import { WorkflowExecutionDrawer } from './WorkflowExecutionDrawer';

/**
 * 单轮 run 的执行片段（阶段 7 trace_span）瀑布图。
 *
 * 台账记录是从消息行「还原」的执行过程，这里展示的是后端埋点记录的
 * 「原始」执行片段：每次 LLM 调用（ReAct 每轮一条）、每次工具执行、
 * 每轮知识检索的精确起止与耗时。点开才拉取
 * （GET /api/conversation/trajectory/spans），失败降级为错误提示，
 * 不影响台账本身。
 */

const TYPE_META: Record<string, { label: string; tone: string }> = {
  llm: { label: 'LLM', tone: 'violet' },
  tool: { label: '工具', tone: 'amber' },
  retrieval: { label: '检索', tone: 'green' },
  node: { label: '节点', tone: 'neutral' },
};

/** meta 是 jsonb 原样字符串；解析失败按「没有 meta」处理，不让脏数据崩页面 */
function metaOf(span: TrajectorySpan): Record<string, unknown> {
  if (!span.meta) return {};
  try {
    const parsed = JSON.parse(span.meta) as unknown;
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

interface Props {
  /** run_id；进行中一轮尚未落库时缺省 → 整块不渲染 */
  runId?: string;
}

export function TrajectorySpans({ runId }: Props) {
  const [open, setOpen] = useState(false);
  const [spans, setSpans] = useState<TrajectorySpan[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  /** 正在下钻的 workflow 执行 id；null = 抽屉关闭 */
  const [wfExecutionId, setWfExecutionId] = useState<string | null>(null);
  /** 已加载的 run_id：runId 变化时强制重拉，不会拿到别的 run 的数据 */
  const loadedRunRef = useRef<string | null>(null);
  /** 丢弃过期响应（快速开合时） */
  const seqRef = useRef(0);

  if (!runId) return null;

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (!next) return;
    if (loadedRunRef.current === runId && spans !== null) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    conversationApi
      .listTrajectorySpans(runId)
      .then((data) => {
        if (seq !== seqRef.current) return;
        loadedRunRef.current = runId;
        setSpans(data);
      })
      .catch((e: unknown) => {
        if (seq !== seqRef.current) return;
        setError(e instanceof Error ? e.message : '片段加载失败');
      })
      .finally(() => {
        if (seq === seqRef.current) setLoading(false);
      });
  };

  // 瀑布坐标窗：以片段自身的首尾为准（run 起点可能早于首个片段开始）
  let windowStart = Number.MAX_SAFE_INTEGER;
  let windowEnd = 0;
  for (const s of spans ?? []) {
    if (s.start_at < windowStart) windowStart = s.start_at;
    if (s.end_at > windowEnd) windowEnd = s.end_at;
  }
  const windowMs = Math.max(windowEnd - windowStart, 1);

  const count = spans?.length;

  return (
    <div className="traj-spans">
      <button
        type="button"
        className="traj-spans-toggle"
        aria-expanded={open}
        onClick={(e) => {
          // 轮次行的点击是「折叠整轮」，这里要挡住冒泡
          e.stopPropagation();
          toggle();
        }}
      >
        <span className="traj-spans-caret">{open ? '▾' : '▸'}</span>
        执行片段
        {count !== undefined && count > 0 && (
          <span className="traj-spans-count">{count}</span>
        )}
      </button>

      {open && loading && <span className="traj-spans-hint">加载中…</span>}
      {open && error && (
        <span className="traj-spans-hint traj-spans-error">{error}</span>
      )}
      {open && !loading && !error && count === 0 && (
        <span className="traj-spans-hint">
          该 run 没有执行片段（早于阶段 7 的数据或埋点未覆盖）
        </span>
      )}

      {open && count !== undefined && count > 0 && (
        <div className="traj-spans-list">
          {(spans ?? []).map((s) => {
            const meta = TYPE_META[s.span_type] ?? {
              label: s.span_type,
              tone: 'neutral',
            };
            // 命中前缀缓存的输入 token：只对 llm 片段有意义，缺失时为 0（不显示）
            const spanMeta = metaOf(s);
            const cachedTokens = Number(spanMeta.cache_read_tokens ?? 0);
            // workflow 工具调用的 tool span 带 execution_id → 可下钻看画布内部节点
            const wfExecId =
              s.span_type === 'tool' && spanMeta.execution_id
                ? String(spanMeta.execution_id)
                : '';
            const left = ((s.start_at - windowStart) / windowMs) * 100;
            const width = Math.max((s.duration_ms / windowMs) * 100, 0.8);
            const expanded = expandedId === s.span_id;
            return (
              <div key={s.span_id}>
                <div
                  className={`traj-spans-item${expanded ? ' expanded' : ''}`}
                  data-status={s.status}
                  onClick={() => setExpandedId(expanded ? null : s.span_id)}
                >
                  <span className={`traj-kind-tag traj-tone-${meta.tone}`}>
                    {meta.label}
                  </span>
                  <span className="traj-spans-name" title={s.name}>
                    {s.status === 'error' && '✕ '}
                    {s.status === 'degraded' && '⚠ '}
                    {s.name || s.span_type}
                  </span>
                  <span className="traj-spans-track">
                    <span
                      className="traj-spans-bar"
                      data-type={s.span_type}
                      style={{ left: `${left}%`, width: `${width}%` }}
                    />
                  </span>
                  <span className="traj-spans-duration">
                    {formatDuration(s.duration_ms)}
                  </span>
                  {s.span_type === 'llm' && cachedTokens > 0 && (
                    <span className="traj-spans-cached">
                      缓存 {formatTokens(cachedTokens)}
                    </span>
                  )}
                </div>
                {expanded && (
                  <pre className="traj-spans-detail">
                    {JSON.stringify(
                      {
                        span_id: s.span_id,
                        span_type: s.span_type,
                        status: s.status,
                        start_clock: formatClock(s.start_at),
                        end_clock: formatClock(s.end_at),
                        duration_ms: s.duration_ms,
                        prompt_tokens: s.prompt_tokens,
                        completion_tokens: s.completion_tokens,
                        ...metaOf(s),
                      },
                      null,
                      2,
                    )}
                  </pre>
                )}
                {expanded && wfExecId && (
                  <button
                    type="button"
                    className="traj-wf-open"
                    onClick={(e) => {
                      e.stopPropagation();
                      setWfExecutionId(wfExecId);
                    }}
                  >
                    查看工作流执行 #{wfExecId}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <WorkflowExecutionDrawer
        executionId={wfExecutionId}
        key={wfExecutionId ?? 'none'}
        onClose={() => setWfExecutionId(null)}
      />
    </div>
  );
}

export default TrajectorySpans;
