import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Drawer, Empty, Spin, Table, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { TrajectorySpans } from '@/pages/bot/ide/trajectory/TrajectorySpans';
import { evalRunApi } from '@/service/eval';
import type { EvalResult, EvalResultStatus } from '@/service/eval';
import { StatusTag } from '@/components/StatusTag';
import { formatMicroUSD, formatTime } from '@/utils/format';
import {
  RUN_STATUS,
  RESULT_STATUS,
  fmtDuration,
  fmtPercent,
  isScoringPending,
} from './shared';

interface Props {
  runId: string;
  onClose: () => void;
}

/** pass rate 扁平圆环：1px 描边语义、主色进度、无渐变无阴影 */
function PassRing({ rate }: { rate: number }) {
  const size = 96;
  const r = 38;
  const circumference = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, rate));
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      style={{ flexShrink: 0 }}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--mc-fill-quaternary)"
        strokeWidth={8}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--mc-primary)"
        strokeWidth={8}
        strokeDasharray={`${circumference * pct} ${circumference}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text
        x={size / 2}
        y={size / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={16}
        fontWeight={600}
        fill="var(--mc-text)"
      >
        {Math.round(pct * 100)}%
      </text>
    </svg>
  );
}

const DIST_META: Record<EvalResultStatus, { label: string; color: string }> = {
  1: { label: '通过', color: 'var(--mc-success)' },
  2: { label: '未通过', color: 'var(--mc-error)' },
  3: { label: '出错', color: 'var(--mc-warning)' },
  /** 跳过用中性灰：border-strong 明暗两套 token 都有定义 */
  4: { label: '跳过', color: 'var(--mc-border-strong)' },
};

/** 状态分布：四段堆叠条 + 图例（counts 由 results 聚合） */
function DistBar({ results }: { results: EvalResult[] }) {
  if (results.length === 0) return null;
  const counts = results.reduce(
    (acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }),
    {} as Record<number, number>,
  );
  const ordered = ([1, 2, 3, 4] as EvalResultStatus[]).filter((s) => counts[s]);

  return (
    <div style={{ marginBottom: 16 }}>
      <div className="dist-bar">
        {ordered.map((s) => (
          <div
            key={s}
            style={{
              width: `${(counts[s] / results.length) * 100}%`,
              background: DIST_META[s].color,
            }}
            title={`${DIST_META[s].label} ${counts[s]}`}
          />
        ))}
      </div>
      <div className="dist-legend">
        {ordered.map((s) => (
          <span key={s}>
            <span
              className="dist-dot"
              style={{ background: DIST_META[s].color }}
            />
            {DIST_META[s].label} {counts[s]}
          </span>
        ))}
        <span>共 {results.length} 条</span>
      </div>
    </div>
  );
}

/**
 * 评测报告抽屉：指标带（pass rate 环 + 通过/均分/耗时/成本）→ 状态分布 →
 * 结果表（逐 case 可下钻到阶段 7 的 trace_span）。
 * 跑测中轮询，终态自动停。
 */
export function ReportDrawer({ runId, onClose }: Props) {
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ['eval-run-detail', runId],
    queryFn: () => evalRunApi.getRun(runId),
    enabled: !!runId,
    refetchInterval: (query) => {
      const status = query.state.data?.run.status;
      return status === 1 || status === 2 ? 2000 : false;
    },
  });
  const detail = detailQuery.data;

  const cancelMutation = useMutation({
    mutationFn: (id: string) => evalRunApi.cancelRun(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['eval-runs'] });
      queryClient.invalidateQueries({ queryKey: ['eval-run-detail', runId] });
      message.success('已取消');
    },
    onError: (e: Error) => message.error(e.message),
  });

  const resultColumns: ColumnsType<EvalResult> = [
    {
      title: '用例输入',
      dataIndex: 'case_input',
      key: 'case_input',
      render: (value: string | undefined, record) => (
        <span style={{ fontSize: 13 }}>
          {value || `用例 #${record.case_id}`}
        </span>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: EvalResultStatus) => {
        const meta = RESULT_STATUS[status];
        return (
          <StatusTag tone={meta?.tone ?? 'neutral'}>
            {meta?.label ?? status}
          </StatusTag>
        );
      },
    },
    {
      title: '分数',
      dataIndex: 'score',
      key: 'score',
      width: 90,
      align: 'right',
      render: (score: number, record) =>
        isScoringPending(record) ? (
          <StatusTag tone="neutral">待评分</StatusTag>
        ) : (
          score
        ),
    },
    {
      title: '耗时',
      dataIndex: 'latency_ms',
      key: 'latency_ms',
      width: 100,
      align: 'right',
      render: (ms?: number) => fmtDuration(ms),
    },
    {
      title: '评分依据',
      dataIndex: 'reason',
      key: 'reason',
      width: 260,
      render: (reason: string | undefined, record: EvalResult) =>
        isScoringPending(record) ? (
          <span style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}>
            评分器 M3 接入后回填
          </span>
        ) : reason ? (
          <span style={{ fontSize: 12, color: 'var(--mc-text-secondary)' }}>
            {reason}
          </span>
        ) : (
          <span style={{ color: 'var(--mc-text-tertiary)' }}>—</span>
        ),
    },
  ];

  const run = detail?.run;
  const results = detail?.results ?? [];
  const running = run?.status === 1 || run?.status === 2;
  /** 全部 case 都在等 M3 评分时，均分显示「待评分」而不是 0.0 */
  const allPending =
    results.length > 0 && results.every((r) => isScoringPending(r));
  const totalLatency = results.reduce((sum, r) => sum + (r.latency_ms ?? 0), 0);
  const totalCost = results.reduce((sum, r) => sum + (r.cost ?? 0), 0);

  return (
    <Drawer
      title="评测报告"
      open={!!runId}
      width={960}
      onClose={onClose}
      destroyOnHidden
    >
      {detailQuery.isLoading || !run ? (
        <div style={{ padding: 40, textAlign: 'center' }}>
          <Spin />
        </div>
      ) : (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginBottom: 16,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: 15, fontWeight: 600 }}>
              版本 {run.version}
            </span>
            <StatusTag tone={RUN_STATUS[run.status]?.tone ?? 'neutral'} dot>
              {RUN_STATUS[run.status]?.label ?? run.status}
            </StatusTag>
            <span style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}>
              {formatTime(run.created_at)}
              {run.completed_at ? ` → ${formatTime(run.completed_at)}` : ''}
            </span>
            <div style={{ flex: 1 }} />
            {running && (
              <Button
                size="small"
                danger
                loading={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate(run.id)}
              >
                取消本次评测
              </Button>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              gap: 16,
              alignItems: 'center',
              marginBottom: 16,
              flexWrap: 'wrap',
            }}
          >
            <PassRing rate={run.pass_rate ?? 0} />
            <div className="stat-row" style={{ flex: 1, minWidth: 280 }}>
              <div className="stat-card">
                <div className="stat-label">通过 / 总数</div>
                <div className="stat-value">
                  {run.case_passed ?? 0} / {run.case_total ?? 0}
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-label">均分</div>
                <div className="stat-value">
                  {allPending ? (
                    <StatusTag tone="neutral">待评分</StatusTag>
                  ) : run.avg_score !== undefined ? (
                    run.avg_score.toFixed(1)
                  ) : (
                    '—'
                  )}
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-label">总耗时</div>
                <div className="stat-value">{fmtDuration(totalLatency)}</div>
                <div className="stat-hint">各 case 耗时之和</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">总成本</div>
                <div className="stat-value">
                  {totalCost > 0 ? (
                    formatMicroUSD(totalCost)
                  ) : (
                    <span
                      style={{ color: 'var(--mc-text-tertiary)', fontSize: 14 }}
                    >
                      未结算
                    </span>
                  )}
                </div>
                <div className="stat-hint">与 run_record 逐条对齐</div>
              </div>
            </div>
          </div>

          {run.failed_reason && (
            <div
              style={{
                background: 'var(--mc-error-bg)',
                color: 'var(--mc-error)',
                borderRadius: 4,
                padding: '8px 12px',
                marginBottom: 12,
                fontSize: 12,
              }}
            >
              {run.failed_reason}
            </div>
          )}

          <DistBar results={results} />

          {results.length === 0 && !running ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <span style={{ fontSize: 12 }}>这个 run 没有 case 结果</span>
              }
              style={{ padding: '24px 0' }}
            />
          ) : (
            <Table
              size="small"
              rowKey="id"
              columns={resultColumns}
              dataSource={results}
              pagination={false}
              loading={detailQuery.isFetching && results.length === 0}
              expandable={{
                expandedRowRender: (record) => (
                  <div
                    style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                  >
                    {record.output && (
                      <div>
                        <div
                          style={{
                            fontSize: 12,
                            color: 'var(--mc-text-tertiary)',
                          }}
                        >
                          回答
                        </div>
                        <pre
                          style={{
                            margin: '4px 0 0',
                            padding: 8,
                            background: 'var(--mc-fill-quaternary)',
                            borderRadius: 4,
                            fontSize: 12,
                            whiteSpace: 'pre-wrap',
                            maxHeight: 240,
                            overflow: 'auto',
                          }}
                        >
                          {record.output}
                        </pre>
                      </div>
                    )}
                    {record.chat_run_id && (
                      <TrajectorySpans runId={record.chat_run_id} />
                    )}
                  </div>
                ),
                rowExpandable: (record) =>
                  !!record.output || !!record.chat_run_id,
              }}
            />
          )}
          <div
            style={{
              marginTop: 8,
              fontSize: 11,
              color: 'var(--mc-text-tertiary)',
            }}
          >
            pass rate {fmtPercent(run.pass_rate)} · case
            结果按创建时间倒序；点开行首箭头查看回答与执行片段
          </div>
        </>
      )}
    </Drawer>
  );
}
