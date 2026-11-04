import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Empty, Segmented, Select, Spin, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ReloadOutlined } from '@ant-design/icons';
import { observabilityApi } from '@/service/observability';
import type { CostBucket, CostGroupBy } from '@/service/observability';
import { useSpaceStore } from '@/stores/space';

const RANGE_OPTIONS = [
  { label: '近 7 天', value: 7 },
  { label: '近 30 天', value: 30 },
  { label: '近 90 天', value: 90 },
];

const BORDER = '1px solid var(--mc-border)';

/** 微美元 → 美元（小于 0.0001 不显示成 0.0000，避免被误读成未定价） */
function fmtUSD(uusd: number): string {
  const usd = uusd / 1_000_000;
  if (uusd > 0 && usd < 0.0001) return '< $0.0001';
  return `$${usd.toFixed(4)}`;
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function bucketLabel(bucket: CostBucket): string {
  if (bucket.label) return bucket.label;
  return bucket.key || '—';
}

/** 按天：手写 SVG 折线（与轨迹面板同一套画法，不引图表库） */
function CostLineChart({ buckets }: { buckets: CostBucket[] }) {
  const width = 760;
  const height = 200;
  const padX = 40;
  const padY = 24;
  const maxCost = Math.max(...buckets.map((b) => b.cost), 1);
  const stepX = buckets.length > 1 ? (width - padX * 2) / (buckets.length - 1) : 0;

  const points = buckets.map((bucket, index) => {
    const x = padX + index * stepX;
    const y = height - padY - (bucket.cost / maxCost) * (height - padY * 2);
    return { x, y, bucket };
  });
  const labelStep = Math.max(1, Math.ceil(buckets.length / 8));

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height }}>
      <line
        x1={padX}
        y1={height - padY}
        x2={width - padX}
        y2={height - padY}
        stroke="var(--mc-border)"
      />
      <polyline
        fill="none"
        stroke="var(--mc-primary)"
        strokeWidth={2}
        points={points.map((p) => `${p.x},${p.y}`).join(' ')}
      />
      {points.map((p, index) => (
        <g key={p.bucket.key}>
          <circle cx={p.x} cy={p.y} r={3} fill="var(--mc-primary)" />
          {index % labelStep === 0 && (
            <text
              x={p.x}
              y={height - padY + 14}
              fontSize={10}
              textAnchor="middle"
              fill="var(--mc-text-tertiary)"
            >
              {p.bucket.key.slice(5)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

/** 按智能体 / 按模型：横向条形（成本占比一眼可比） */
function CostBarList({ buckets }: { buckets: CostBucket[] }) {
  const maxCost = Math.max(...buckets.map((b) => b.cost), 1);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {buckets.map((bucket) => (
        <div key={bucket.key} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 200,
              fontSize: 12,
              color: 'var(--mc-text-secondary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={bucketLabel(bucket)}
          >
            {bucketLabel(bucket)}
          </div>
          <div style={{ flex: 1, height: 14, background: 'var(--mc-fill-quaternary)', borderRadius: 2 }}>
            <div
              style={{
                width: `${Math.max((bucket.cost / maxCost) * 100, 0)}%`,
                height: '100%',
                background: 'var(--mc-primary)',
                borderRadius: 2,
              }}
            />
          </div>
          <div style={{ width: 96, textAlign: 'right', fontSize: 12 }}>
            {bucket.cost > 0 ? fmtUSD(bucket.cost) : '未定价'}
          </div>
          <div style={{ width: 64, textAlign: 'right', fontSize: 12, color: 'var(--mc-text-tertiary)' }}>
            {bucket.runs} run
          </div>
        </div>
      ))}
    </div>
  );
}

export default function ObservabilityPage() {
  const space = useSpaceStore((s) => s.currentSpace);
  const spaceId = space?.space_id ? String(space.space_id) : '';
  const [rangeDays, setRangeDays] = useState(7);
  const [groupBy, setGroupBy] = useState<CostGroupBy>('day');
  /** 时间窗右端锚点：渲染必须纯，读时间只在 lazy initializer 和事件回调里 */
  const [nowMs, setNowMs] = useState(() => Date.now());

  const params = useMemo(() => {
    const to = nowMs;
    const from = to - rangeDays * 24 * 60 * 60 * 1000;
    return { space_id: spaceId, from_ms: from, to_ms: to, group_by: groupBy };
  }, [spaceId, rangeDays, groupBy, nowMs]);

  const { data: buckets = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ['observability-cost', params],
    queryFn: () => observabilityApi.costSummary(params),
    enabled: !!spaceId,
  });

  const totals = useMemo(
    () =>
      buckets.reduce(
        (acc, bucket) => ({
          runs: acc.runs + bucket.runs,
          input: acc.input + bucket.input_tokens,
          output: acc.output + bucket.output_tokens,
          cached: acc.cached + (bucket.cache_read_tokens ?? 0),
          cost: acc.cost + bucket.cost,
        }),
        { runs: 0, input: 0, output: 0, cached: 0, cost: 0 },
      ),
    [buckets],
  );

  const sorted = useMemo(() => {
    if (groupBy === 'day') return buckets;
    return [...buckets].sort((a, b) => b.cost - a.cost);
  }, [buckets, groupBy]);

  const columns: ColumnsType<CostBucket> = [
    { title: groupBy === 'day' ? '日期' : '对象', dataIndex: 'key', key: 'key', render: (_, r) => bucketLabel(r) },
    { title: 'Run 数', dataIndex: 'runs', key: 'runs', width: 100, align: 'right' },
    { title: '输入 tokens', dataIndex: 'input_tokens', key: 'in', width: 130, align: 'right', render: fmtTokens },
    { title: '输出 tokens', dataIndex: 'output_tokens', key: 'out', width: 130, align: 'right', render: fmtTokens },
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
    },
    {
      title: '成本',
      dataIndex: 'cost',
      key: 'cost',
      width: 130,
      align: 'right',
      render: (cost: number) => (cost > 0 ? fmtUSD(cost) : <span style={{ color: 'var(--mc-text-tertiary)' }}>未定价</span>),
    },
  ];
  /** 缓存命中率：命中 token / 输入 token（未上报时显示 —） */
  const hitRate =
    totals.input > 0 && totals.cached > 0
      ? `${((totals.cached / totals.input) * 100).toFixed(1)}%`
      : '—';

  const summaryCell = (title: string, value: string, hint?: string) => (
    <div style={{ flex: 1, padding: '14px 16px', border: BORDER, borderRadius: 4 }}>
      <div style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}>{title}</div>
      <div style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.4 }}>{value}</div>
      {hint && <div style={{ fontSize: 11, color: 'var(--mc-text-tertiary)' }}>{hint}</div>}
    </div>
  );

  return (
    <div style={{ padding: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>观测 · 成本</div>
        <div style={{ flex: 1 }} />
        <Select
          size="small"
          value={rangeDays}
          options={RANGE_OPTIONS}
          onChange={setRangeDays}
          style={{ width: 120 }}
        />
        <Segmented
          size="small"
          value={groupBy}
          onChange={(v) => setGroupBy(v as CostGroupBy)}
          options={[
            { label: '按天', value: 'day' },
            { label: '按智能体', value: 'agent' },
            { label: '按模型', value: 'model' },
          ]}
        />
        <Button
          size="small"
          icon={<ReloadOutlined />}
          loading={isFetching}
          onClick={() => {
            setNowMs(Date.now());
            refetch();
          }}
        >
          刷新
        </Button>
      </div>

      <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
        {summaryCell('总成本（估算）', fmtUSD(totals.cost), '按落库时的定价快照累加')}
        {summaryCell('Run 数', String(totals.runs), '只统计已完成的 run')}
        {summaryCell('输入 tokens', fmtTokens(totals.input))}
        {summaryCell('输出 tokens', fmtTokens(totals.output))}
        {summaryCell('缓存 tokens', fmtTokens(totals.cached), `命中率 ${hitRate}`)}
      </div>

      {!spaceId ? (
        <Empty description="请先选择空间" />
      ) : isLoading ? (
        <div style={{ padding: 60, textAlign: 'center' }}>
          <Spin />
        </div>
      ) : sorted.length === 0 ? (
        <Empty description="所选区间还没有已完成的 run；跑一轮对话后再回来看" />
      ) : (
        <>
          <div style={{ border: BORDER, borderRadius: 4, padding: 12, marginBottom: 16 }}>
            {groupBy === 'day' ? <CostLineChart buckets={sorted} /> : <CostBarList buckets={sorted} />}
          </div>
          {totals.cost === 0 && (
            <div
              style={{
                border: '1px solid var(--mc-warning-bg)',
                background: 'var(--mc-warning-bg)',
                color: 'var(--mc-warning)',
                borderRadius: 4,
                padding: '8px 12px',
                marginBottom: 12,
                fontSize: 12,
              }}
            >
              这些 run 都没有成本：到「模型服务 → 编辑模型」填每 1M token 单价后，<b>新</b>对话才会有成本；历史 run 不会被改写。
            </div>
          )}
          <Table
            size="small"
            rowKey="key"
            columns={columns}
            dataSource={sorted}
            pagination={false}
          />
        </>
      )}
    </div>
  );
}
