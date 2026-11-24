import { useEffect, useMemo, useState } from 'react';
import { Drawer } from 'antd';
import {
  NODE_RUN_STATUS,
  workflowApi,
  type NodeSpan,
  type WorkflowExecutionDetail,
} from '@/service/workflow';
import { formatClock, formatDuration } from './format';

/**
 * 工作流执行下钻：对话里「workflow 作为工具」被调用时，看这次工具调用
 * **内部**画布跑了哪些节点。
 *
 * 数据来源：后端在 tool span 的 meta 里写了 `execution_id`
 * （application/chat/orchestrator/tool.go），轨迹的「执行片段」展开后点进去，
 * 用已有的 `GET /api/workflow/execution/detail` + `GET /api/workflow/execution/spans`
 * 拉详情 —— 不新增接口、不动 trace_span 结构。
 *
 * 口径与工作流试运行页一致：状态 0 起始、成本是 micro-USD、skipped 不产生 span。
 */

const EXEC_STATUS: Record<number, { label: string; tone: string }> = {
  0: { label: '执行中', tone: 'amber' },
  1: { label: '成功', tone: 'green' },
  2: { label: '失败', tone: 'error' },
  3: { label: '已取消', tone: 'neutral' },
};

const NODE_STATUS: Record<number, { label: string; tone: string }> = {
  0: { label: '执行中', tone: 'amber' },
  1: { label: '成功', tone: 'green' },
  2: { label: '失败', tone: 'error' },
  3: { label: '跳过', tone: 'neutral' },
};

const EXEC_KIND: Record<number, string> = {
  1: '试运行',
  2: '正式',
  3: '评测',
};

/** micro-USD → 美元（与试运行页同一换算，避免两处显示不一致） */
function formatCost(micro: number): string {
  if (!micro) return '—';
  return `$${(micro / 1e6).toFixed(6)}`;
}

interface Props {
  /** workflow execution id；null = 关闭 */
  executionId: string | null;
  onClose: () => void;
}

export function WorkflowExecutionDrawer({ executionId, onClose }: Props) {
  const [detail, setDetail] = useState<WorkflowExecutionDetail | null>(null);
  const [spans, setSpans] = useState<NodeSpan[]>([]);
  // 调用方用 key={executionId} 强制重挂载，所以初始态就是「加载中」——
  // 不在 effect 里同步 setState（那条规则是为了避免级联渲染）
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!executionId) return;
    // alive：抽屉快速切换/关闭时丢弃过期响应
    let alive = true;
    Promise.all([
      workflowApi.getExecution(executionId),
      // span 是附加信息：老执行可能没有，拉失败不影响节点行展示
      workflowApi.listExecutionSpans(executionId).catch(() => null),
    ])
      .then(([exec, spanData]) => {
        if (!alive) return;
        setDetail(exec);
        setSpans(spanData?.spans ?? []);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : '执行详情加载失败');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [executionId]);

  /** 画布节点 → 它自己的 node span + 挂在下面的子 span（如 llm 调用） */
  const spansByNode = useMemo(() => {
    const nodeIdBySpan = new Map<string, string>();
    for (const s of spans) {
      if ((s.parent_span_id ?? '0') === '0') nodeIdBySpan.set(s.id, s.node_id);
    }
    const grouped: Record<string, NodeSpan[]> = {};
    for (const s of spans) {
      const parent = s.parent_span_id ?? '0';
      const owner =
        parent === '0' ? s.node_id : (nodeIdBySpan.get(parent) ?? s.node_id);
      (grouped[owner] ??= []).push(s);
    }
    for (const list of Object.values(grouped)) {
      list.sort((a, b) => a.start_at - b.start_at);
    }
    return grouped;
  }, [spans]);

  const rows = useMemo(
    () => [...(detail?.nodes ?? [])].sort((a, b) => a.seq - b.seq),
    [detail],
  );

  const exec = detail?.execution;
  const execMeta = exec
    ? (EXEC_STATUS[exec.status] ?? {
        label: String(exec.status),
        tone: 'neutral',
      })
    : null;
  // 只报「已结束」的耗时：进行中不拿 Date.now() 现算（渲染期不许有副作用，
  // 而且抽屉不轮询，现算出来的数字也不会自己走）
  const executionMs =
    exec && exec.started_at > 0 && exec.finished_at > 0
      ? exec.finished_at - exec.started_at
      : 0;
  const totalTokens = rows.reduce(
    (sum, r) => sum + (r.prompt_tokens ?? 0) + (r.completion_tokens ?? 0),
    0,
  );
  const totalCost = rows.reduce((sum, r) => sum + (r.cost ?? 0), 0);

  return (
    <Drawer
      open={executionId !== null}
      onClose={onClose}
      width={600}
      title={
        <span className="traj-wf-title">
          工作流执行
          {executionId && <span className="traj-wf-id">#{executionId}</span>}
        </span>
      }
    >
      {loading && <div className="traj-wf-hint">加载执行详情…</div>}
      {error && <div className="traj-wf-hint traj-wf-error">{error}</div>}

      {exec && (
        <>
          <dl className="traj-meta-list">
            <div className="traj-meta-row">
              <dt>状态</dt>
              <dd>
                <span className={`traj-kind-tag traj-tone-${execMeta?.tone}`}>
                  {execMeta?.label}
                </span>
                {exec.error ? (
                  <span className="traj-wf-node-error"> {exec.error}</span>
                ) : null}
              </dd>
            </div>
            <div className="traj-meta-row">
              <dt>类型</dt>
              <dd>{EXEC_KIND[exec.kind] ?? `#${exec.kind}`}</dd>
            </div>
            <div className="traj-meta-row">
              <dt>耗时</dt>
              <dd>
                {executionMs > 0 ? formatDuration(executionMs) : '进行中'}
                {exec.finished_at > 0 && (
                  <span className="traj-wf-sub">
                    {' '}
                    · {formatClock(exec.started_at)} →{' '}
                    {formatClock(exec.finished_at)}
                  </span>
                )}
              </dd>
            </div>
            <div className="traj-meta-row">
              <dt>节点</dt>
              <dd>
                {rows.length} 个 · 跳过{' '}
                {
                  rows.filter((r) => r.status === NODE_RUN_STATUS.SKIPPED)
                    .length
                }{' '}
                个
              </dd>
            </div>
            <div className="traj-meta-row">
              <dt>用量</dt>
              <dd>
                {totalTokens > 0
                  ? `${totalTokens} tokens · ${formatCost(totalCost)}`
                  : '未消耗模型调用'}
              </dd>
            </div>
          </dl>

          <div className="traj-section">
            <div className="traj-section-title">节点时间线</div>
            {rows.length === 0 ? (
              <div className="traj-section-empty">该执行没有节点记录</div>
            ) : (
              <div className="traj-wf-nodes">
                {rows.map((row) => {
                  const statusMeta =
                    NODE_STATUS[row.status] ??
                    ({ label: String(row.status), tone: 'neutral' } as const);
                  const durationMs =
                    row.finished_at > 0 && row.started_at > 0
                      ? row.finished_at - row.started_at
                      : null;
                  const tokens =
                    (row.prompt_tokens ?? 0) + (row.completion_tokens ?? 0);
                  const nodeSpans = spansByNode[row.node_id] ?? [];
                  return (
                    <div key={row.id} className="traj-wf-node">
                      <div className="traj-wf-node-head">
                        <span className="traj-wf-node-id">{row.node_id}</span>
                        <span className="traj-wf-node-type">
                          {row.node_type}
                        </span>
                        <span
                          className={`traj-kind-tag traj-tone-${statusMeta.tone}`}
                        >
                          {statusMeta.label}
                        </span>
                        <span className="traj-wf-node-meta">
                          {durationMs === null
                            ? '进行中'
                            : formatDuration(durationMs)}
                          {tokens > 0
                            ? ` · ${tokens} tok · ${formatCost(row.cost ?? 0)}`
                            : ''}
                        </span>
                      </div>
                      {row.error && (
                        <div className="traj-wf-node-error">{row.error}</div>
                      )}
                      {nodeSpans.map((span) => (
                        <div
                          key={span.id}
                          className={`traj-wf-span${
                            (span.parent_span_id ?? '0') !== '0' ? ' child' : ''
                          }`}
                        >
                          <span className="traj-wf-span-name">
                            {(span.parent_span_id ?? '0') !== '0' ? '↳ ' : ''}
                            {span.name}
                          </span>
                          <span className="traj-wf-span-meta">
                            {formatDuration(span.duration_ms)}
                            {span.prompt_tokens + span.completion_tokens > 0
                              ? ` · ${span.prompt_tokens + span.completion_tokens} tok`
                              : ''}
                            {span.status !== 'ok' ? ` · ${span.status}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {exec.output_json && exec.output_json !== '{}' && (
            <div className="traj-section">
              <div className="traj-section-title">执行输出</div>
              <pre className="traj-code">{prettyJSON(exec.output_json)}</pre>
            </div>
          )}
        </>
      )}
    </Drawer>
  );
}

/** output_json 是字符串；坏 JSON 原样显示，不吞掉用户唯一的线索 */
function prettyJSON(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw) as unknown, null, 2);
  } catch {
    return raw;
  }
}

export default WorkflowExecutionDrawer;
