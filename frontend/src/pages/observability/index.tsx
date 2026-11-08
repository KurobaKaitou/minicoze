import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Empty, Segmented, Spin, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { observabilityApi } from '@/service/observability';
import type { CostBucket, CostGroupBy } from '@/service/observability';
import { useSpaceStore } from '@/stores/space';
import { formatMicroUSD as fmtUSD } from '@/utils/format';
import { RankBars, TrendChart } from './charts';

const DAY_MS = 24 * 60 * 60 * 1000;

const RANGE_OPTIONS = [
  { label: '近 7 天', value: 7 },
  { label: '近 30 天', value: 30 },
  { label: '近 90 天', value: 90 },
];

interface Totals {
  runs: number;
  input: number;
  output: number;
  cached: number;
  cost: number;
}

function sumBuckets(buckets: CostBucket[]): Totals {
  return buckets.reduce(
    (acc, b) => ({
      runs: acc.runs + b.runs,
      input: acc.input + b.input_tokens,
      output: acc.output + b.output_tokens,
      cached: acc.cached + (b.cache_read_tokens ?? 0),
      cost: acc.cost + b.cost,
    }),
    { runs: 0, input: 0, output: 0, cached: 0, cost: 0 },
  );
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function bucketLabel(bucket: CostBucket): string {
  return bucket.label || bucket.key || '—';
}

/** 「较上期」走势：信息性指标，不上语义色；上期为 0 且本期有值显示「新增」 */
function Delta({
  cur,
  prev,
  fmt,
}: {
  cur: number;
  prev: number;
  fmt: (n: number) => string;
}) {
  if (cur === 0 && prev === 0) return null;
  if (prev === 0) {
    return (
      <span className="stat-delta" title={`上一周期（${fmt(0)}）`}>
        新增
      </span>
    );
  }
  const pct = ((cur - prev) / prev) * 100;
  const arrow = pct >= 0 ? '↑' : '↓';
  const abs =
    Math.abs(pct) >= 100
      ? Math.round(Math.abs(pct)).toString()
      : Math.abs(pct).toFixed(1);
  return (
    <span className="stat-delta" title={`上一周期 ${fmt(prev)}`}>
      {arrow} {abs}%
    </span>
  );
}

export default function ObservabilityPage() {
  const space = useSpaceStore((s) => s.currentSpace);
  const spaceId = space?.space_id ? String(space.space_id) : '';
  const [rangeDays, setRangeDays] = useState(7);
  /** 明细表的分组维度（图表与排行常驻，不再和表格共用一个开关） */
  const [dim, setDim] = useState<CostGroupBy>('day');
  /** 时间窗右端锚点：渲染必须纯，读时间只在 lazy initializer 和事件回调里 */
  const [nowMs, setNowMs] = useState(() => Date.now());

  // day 窗口取 2 倍时长：右半是当前周期（图表 + KPI），左半只用来算「较上期」
  const dayQuery = useQuery({
    queryKey: ['observability-cost', 'day', spaceId, rangeDays, nowMs],
    queryFn: () =>
      observabilityApi.costSummary({
        space_id: spaceId,
        from_ms: nowMs - rangeDays * 2 * DAY_MS,
        to_ms: nowMs,
        group_by: 'day',
      }),
    enabled: !!spaceId,
  });
  const agentQuery = useQuery({
    queryKey: ['observability-cost', 'agent', spaceId, rangeDays, nowMs],
    queryFn: () =>
      observabilityApi.costSummary({
        space_id: spaceId,
        from_ms: nowMs - rangeDays * DAY_MS,
        to_ms: nowMs,
        group_by: 'agent',
      }),
    enabled: !!spaceId,
  });
  const modelQuery = useQuery({
    queryKey: ['observability-cost', 'model', spaceId, rangeDays, nowMs],
    queryFn: () =>
      observabilityApi.costSummary({
        space_id: spaceId,
        from_ms: nowMs - rangeDays * DAY_MS,
        to_ms: nowMs,
        group_by: 'model',
      }),
    enabled: !!spaceId,
  });

  /** 本地时区的窗口起点日期（YYYY-MM-DD），用来把 2 倍窗口的 day 分桶切成两半 */
  const boundary = useMemo(() => {
    const d = new Date(nowMs - rangeDays * DAY_MS);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }, [nowMs, rangeDays]);

  const { curTotals, prevTotals, curDayBuckets } = useMemo(() => {
    const all = dayQuery.data ?? [];
    const cur = all.filter((b) => b.key >= boundary);
    const prev = all.filter((b) => b.key < boundary);
    return {
      curTotals: sumBuckets(cur),
      prevTotals: sumBuckets(prev),
      curDayBuckets: cur,
    };
  }, [dayQuery.data, boundary]);

  const agentBuckets = useMemo(() => agentQuery.data ?? [], [agentQuery.data]);
  const modelBuckets = useMemo(() => modelQuery.data ?? [], [modelQuery.data]);

  const hitRate =
    curTotals.input > 0 && curTotals.cached > 0
      ? `${((curTotals.cached / curTotals.input) * 100).toFixed(1)}%`
      : '—';

  const tableSource = useMemo(() => {
    if (dim === 'day') return curDayBuckets;
    if (dim === 'agent')
      return [...agentBuckets].sort((a, b) => b.cost - a.cost);
    return [...modelBuckets].sort((a, b) => b.cost - a.cost);
  }, [dim, curDayBuckets, agentBuckets, modelBuckets]);

  const columns: ColumnsType<CostBucket> = [
    {
      title: dim === 'day' ? '日期' : '对象',
      dataIndex: 'key',
      key: 'key',
      render: (_, r) => bucketLabel(r),
    },
    {
      title: 'Run 数',
      dataIndex: 'runs',
      key: 'runs',
      width: 100,
      align: 'right',
      sorter: (a, b) => a.runs - b.runs,
    },
    {
      title: '输入 tokens',
      dataIndex: 'input_tokens',
      key: 'in',
      width: 130,
      align: 'right',
      render: fmtTokens,
      sorter: (a, b) => a.input_tokens - b.input_tokens,
    },
    {
      title: '输出 tokens',
      dataIndex: 'output_tokens',
      key: 'out',
      width: 130,
      align: 'right',
      render: fmtTokens,
      sorter: (a, b) => a.output_tokens - b.output_tokens,
    },
    {
      title: '缓存 tokens',
      dataIndex: 'cache_read_tokens',
      key: 'cached',
      width: 130,
      align: 'right',
      render: (n?: number) =>
        n && n > 0 ? (
          fmtTokens(n)
        ) : (
          <span style={{ color: 'var(--mc-text-tertiary)' }}>—</span>
        ),
      sorter: (a, b) => (a.cache_read_tokens ?? 0) - (b.cache_read_tokens ?? 0),
    },
    {
      title: '成本',
      dataIndex: 'cost',
      key: 'cost',
      width: 130,
      align: 'right',
      render: (cost: number) =>
        cost > 0 ? (
          fmtUSD(cost)
        ) : (
          <span style={{ color: 'var(--mc-text-tertiary)' }}>未定价</span>
        ),
      sorter: (a, b) => a.cost - b.cost,
    },
  ];

  const refreshing =
    dayQuery.isFetching || agentQuery.isFetching || modelQuery.isFetching;
  const noData =
    curTotals.runs === 0 &&
    agentBuckets.length === 0 &&
    modelBuckets.length === 0;

  const statCard = (
    label: string,
    value: string,
    opts?: {
      hint?: string;
      delta?: { cur: number; prev: number; fmt: (n: number) => string };
    },
  ) => (
    <div className="stat-card" key={label}>
      <div className="stat-label">
        {label}
        {opts?.delta && (
          <Delta
            cur={opts.delta.cur}
            prev={opts.delta.prev}
            fmt={opts.delta.fmt}
          />
        )}
      </div>
      <div className="stat-value">{value}</div>
      {opts?.hint && <div className="stat-hint">{opts.hint}</div>}
    </div>
  );

  return (
    <div style={{ padding: 20 }}>
      <PageHeader
        title="观测"
        subtitle="run 级成本与 token 用量，按落库时的定价快照结算"
        extra={
          <>
            <Segmented
              size="small"
              value={rangeDays}
              onChange={(v) => {
                setRangeDays(v as number);
                setNowMs(Date.now());
              }}
              options={RANGE_OPTIONS}
            />
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={refreshing}
              onClick={() => setNowMs(Date.now())}
            >
              刷新
            </Button>
          </>
        }
      />

      {!spaceId ? (
        <EmptyState description="请先选择空间" />
      ) : dayQuery.isLoading ? (
        <div style={{ padding: 60, textAlign: 'center' }}>
          <Spin />
        </div>
      ) : (
        <>
          <div className="stat-row" style={{ marginBottom: 16 }}>
            {statCard('总成本（估算）', fmtUSD(curTotals.cost), {
              hint: '按落库时的定价快照累加',
              delta: {
                cur: curTotals.cost,
                prev: prevTotals.cost,
                fmt: fmtUSD,
              },
            })}
            {statCard('Run 数', String(curTotals.runs), {
              hint: '只统计已完成的 run',
              delta: {
                cur: curTotals.runs,
                prev: prevTotals.runs,
                fmt: (n) => `${n} run`,
              },
            })}
            {statCard('输入 tokens', fmtTokens(curTotals.input), {
              delta: {
                cur: curTotals.input,
                prev: prevTotals.input,
                fmt: fmtTokens,
              },
            })}
            {statCard('输出 tokens', fmtTokens(curTotals.output), {
              delta: {
                cur: curTotals.output,
                prev: prevTotals.output,
                fmt: fmtTokens,
              },
            })}
            {statCard('缓存命中率', hitRate, {
              hint: `缓存 ${fmtTokens(curTotals.cached)} tokens`,
            })}
          </div>

          {noData ? (
            <EmptyState description="所选区间还没有已完成的 run；跑一轮对话后再回来看" />
          ) : (
            <>
              <div className="panel-card" style={{ marginBottom: 16 }}>
                <div className="panel-head">
                  <span className="panel-title">按天成本趋势</span>
                  <span className="panel-sub">悬浮查看当天明细</span>
                </div>
                {curDayBuckets.length === 0 ? (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      <span style={{ fontSize: 12 }}>
                        本周期没有已完成的 run
                      </span>
                    }
                    style={{ padding: '24px 0' }}
                  />
                ) : (
                  <TrendChart buckets={curDayBuckets} />
                )}
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: 16,
                  marginBottom: 16,
                  flexWrap: 'wrap',
                }}
              >
                <div
                  className="panel-card"
                  style={{ flex: '1 1 380px', minWidth: 320 }}
                >
                  <div className="panel-head">
                    <span className="panel-title">按智能体排行</span>
                    <span className="panel-sub">
                      合计 {fmtUSD(sumBuckets(agentBuckets).cost)} ·{' '}
                      {sumBuckets(agentBuckets).runs} run
                    </span>
                  </div>
                  {agentQuery.isLoading ? (
                    <div style={{ padding: 32, textAlign: 'center' }}>
                      <Spin />
                    </div>
                  ) : agentBuckets.length === 0 ? (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      imageStyle={{ height: 40 }}
                      description={
                        <span style={{ fontSize: 12 }}>暂无数据</span>
                      }
                      style={{ padding: '12px 0' }}
                    />
                  ) : (
                    <RankBars buckets={agentBuckets} />
                  )}
                </div>
                <div
                  className="panel-card"
                  style={{ flex: '1 1 380px', minWidth: 320 }}
                >
                  <div className="panel-head">
                    <span className="panel-title">按模型排行</span>
                    <span className="panel-sub">
                      合计 {fmtUSD(sumBuckets(modelBuckets).cost)} ·{' '}
                      {sumBuckets(modelBuckets).runs} run
                    </span>
                  </div>
                  {modelQuery.isLoading ? (
                    <div style={{ padding: 32, textAlign: 'center' }}>
                      <Spin />
                    </div>
                  ) : modelBuckets.length === 0 ? (
                    <Empty
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                      imageStyle={{ height: 40 }}
                      description={
                        <span style={{ fontSize: 12 }}>暂无数据</span>
                      }
                      style={{ padding: '12px 0' }}
                    />
                  ) : (
                    <RankBars buckets={modelBuckets} />
                  )}
                </div>
              </div>

              {curTotals.cost === 0 && (
                <div
                  style={{
                    background: 'var(--mc-warning-bg)',
                    color: 'var(--mc-warning)',
                    borderRadius: 4,
                    padding: '8px 12px',
                    marginBottom: 12,
                    fontSize: 12,
                  }}
                >
                  这些 run 都没有成本：到「模型服务 → 编辑模型」填每 1M token
                  单价后，<b>新</b>对话才会有成本；历史 run 不会被改写。
                </div>
              )}

              <div className="panel-card">
                <div className="panel-head">
                  <span className="panel-title">明细</span>
                  <div style={{ flex: 1 }} />
                  <Segmented
                    size="small"
                    value={dim}
                    onChange={(v) => setDim(v as CostGroupBy)}
                    options={[
                      { label: '按天', value: 'day' },
                      { label: '按智能体', value: 'agent' },
                      { label: '按模型', value: 'model' },
                    ]}
                  />
                </div>
                <Table
                  size="small"
                  rowKey="key"
                  columns={columns}
                  dataSource={tableSource}
                  pagination={false}
                />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
