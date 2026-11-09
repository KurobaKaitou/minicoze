import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Drawer, Empty, Select, Spin, Table } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { StatusTag } from '@/components/StatusTag';
import { TrajectorySpans } from '@/pages/bot/ide/trajectory/TrajectorySpans';
import { evalRunApi } from '@/service/eval';
import type {
  EvalChangeKind,
  EvalResult,
  EvalRunCompareCase,
} from '@/service/eval';
import { formatMicroUSD } from '@/utils/format';
import {
  CHANGE_FILTER_OPTIONS,
  CHANGE_META,
  RESULT_STATUS,
  deltaColor,
  fmtDelta,
  fmtDuration,
  fmtPercent,
  isScoringPending,
  matchesChangeFilter,
} from './shared';
import type { ChangeFilter } from './shared';

interface Props {
  /** 基线 run（较早的一次） */
  baseRunId: string;
  /** 对比 run（较晚的一次） */
  targetRunId: string;
  onClose: () => void;
}

/**
 * 计数条的分段色：转坏最先被看见（红），转好次之（绿），
 * 双过用品牌色（正常态），单边缺失用中性/提示色。
 */
const CHANGE_BAR_COLOR: Record<EvalChangeKind, string> = {
  3: 'var(--mc-error)',
  2: 'var(--mc-success)',
  1: 'var(--mc-primary)',
  4: 'var(--mc-border-strong)',
  5: 'var(--mc-warning)',
  6: 'var(--mc-blue)',
};

/** 计数条的展示顺序：先看回归，再看改善，最后看没变化与单边 */
const COUNT_ORDER: {
  key: keyof CountsView;
  change: EvalChangeKind;
  label: string;
}[] = [
  { key: 'regressed', change: 3, label: '转坏' },
  { key: 'improved', change: 2, label: '转好' },
  { key: 'bothPassed', change: 1, label: '双过' },
  { key: 'bothFailed', change: 4, label: '双未过' },
  { key: 'baseOnly', change: 5, label: '仅基线' },
  { key: 'targetOnly', change: 6, label: '仅对比' },
];

type CountsView = {
  regressed: number;
  improved: number;
  bothPassed: number;
  bothFailed: number;
  baseOnly: number;
  targetOnly: number;
};

/** 成本差（微美元）：0 视为无变化，不显示 "$0.0000" */
function fmtCostDelta(uusd?: number | null): string {
  if (!uusd) return '—';
  return `${uusd > 0 ? '+' : '-'}${formatMicroUSD(Math.abs(uusd))}`;
}

/** 单侧的 case 结果：圆点状态 + 分数（一行里彩色标签只留给「变化」列） */
function SideCell({ result }: { result?: EvalResult }) {
  if (!result) {
    return (
      <span style={{ color: 'var(--mc-text-tertiary)', fontSize: 12 }}>
        未执行
      </span>
    );
  }
  /** M2 时代的历史 run：status=passed + score=0 + reason 带 scoring pending，如实显示「待评分」 */
  if (isScoringPending(result)) {
    return (
      <span title={result.reason}>
        <StatusTag tone="neutral">待评分</StatusTag>
      </span>
    );
  }
  const meta = RESULT_STATUS[result.status];
  return (
    <span
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
      title={result.reason}
    >
      <StatusTag tone={meta?.tone ?? 'neutral'} dot>
        {meta?.label ?? result.status}
      </StatusTag>
      <span
        style={{
          fontSize: 12,
          fontVariantNumeric: 'tabular-nums',
          color: 'var(--mc-text-secondary)',
        }}
      >
        {result.score}
      </span>
    </span>
  );
}

/** 指标行：标签 | 基线 | Δ | 对比 */
interface MetricRow {
  label: string;
  base: string;
  delta: string;
  target: string;
  /** 语义色：undefined = 差值不染色（0 或空） */
  color?: string;
}

/**
 * 评测对比抽屉：两个 run（通常是同 agent 的两个 version）的逐 case diff。
 *
 * 口径（与 IDL 注释一致）：base = 较早的一次，target = 较晚的一次；
 * Δ 一律 target - base，pass rate / 均分正数更优，成本 / 耗时正数更贵更慢。
 * 变化按「是否通过」判定，error 计入未过（新版本跑挂本身就是回归）。
 */
export function CompareDrawer({ baseRunId, targetRunId, onClose }: Props) {
  const [filter, setFilter] = useState<ChangeFilter>('all');

  const compareQuery = useQuery({
    queryKey: ['eval-run-compare', baseRunId, targetRunId],
    queryFn: () => evalRunApi.compareRuns(baseRunId, targetRunId),
    enabled: !!baseRunId && !!targetRunId,
  });
  const compare = compareQuery.data;
  const cases = useMemo(() => compare?.cases ?? [], [compare]);

  const shownCases = useMemo(
    () => cases.filter((item) => matchesChangeFilter(item.change, filter)),
    [cases, filter],
  );

  const counts: CountsView = useMemo(() => {
    const base: CountsView = {
      regressed: 0,
      improved: 0,
      bothPassed: 0,
      bothFailed: 0,
      baseOnly: 0,
      targetOnly: 0,
    };
    for (const item of cases) {
      if (item.change === 3) base.regressed += 1;
      else if (item.change === 2) base.improved += 1;
      else if (item.change === 1) base.bothPassed += 1;
      else if (item.change === 4) base.bothFailed += 1;
      else if (item.change === 5) base.baseOnly += 1;
      else if (item.change === 6) base.targetOnly += 1;
    }
    return base;
  }, [cases]);

  const columns: ColumnsType<EvalRunCompareCase> = [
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
      title: '基线',
      key: 'base',
      width: 132,
      render: (_: unknown, record) => <SideCell result={record.base} />,
    },
    {
      title: '对比',
      key: 'target',
      width: 132,
      render: (_: unknown, record) => <SideCell result={record.target} />,
    },
    {
      title: 'Δ 分数',
      dataIndex: 'score_delta',
      key: 'score_delta',
      width: 84,
      align: 'right',
      render: (value?: number) => (
        <span
          style={{
            fontSize: 12,
            fontVariantNumeric: 'tabular-nums',
            color: deltaColor(value),
          }}
        >
          {fmtDelta(value, 0)}
        </span>
      ),
    },
    {
      title: '变化',
      dataIndex: 'change',
      key: 'change',
      width: 92,
      render: (change: EvalChangeKind) => {
        const meta = CHANGE_META[change];
        return (
          <span title={meta?.hint}>
            <StatusTag tone={meta?.tone ?? 'neutral'}>
              {meta?.label ?? change}
            </StatusTag>
          </span>
        );
      },
    },
  ];

  const metricRows: MetricRow[] = useMemo(() => {
    if (!compare) return [];
    const { base, target, delta } = compare;
    const passedDelta = (target.case_passed ?? 0) - (base.case_passed ?? 0);
    return [
      {
        label: 'pass rate',
        base: fmtPercent(base.pass_rate),
        delta: fmtDelta(
          delta.pass_rate_delta === undefined
            ? undefined
            : delta.pass_rate_delta * 100,
          1,
          '%',
        ),
        target: fmtPercent(target.pass_rate),
        color: deltaColor(
          delta.pass_rate_delta === undefined
            ? undefined
            : delta.pass_rate_delta * 100,
        ),
      },
      {
        label: '均分',
        base: base.avg_score != null ? base.avg_score.toFixed(1) : '—',
        delta: fmtDelta(delta.avg_score_delta),
        target: target.avg_score != null ? target.avg_score.toFixed(1) : '—',
        color: deltaColor(delta.avg_score_delta),
      },
      {
        label: '通过 / 总数',
        base: `${base.case_passed ?? 0} / ${base.case_total ?? 0}`,
        delta: fmtDelta(passedDelta, 0),
        target: `${target.case_passed ?? 0} / ${target.case_total ?? 0}`,
        color: deltaColor(passedDelta),
      },
      {
        label: '总成本',
        base: base.total_cost ? formatMicroUSD(base.total_cost) : '未结算',
        delta: fmtCostDelta(delta.cost_delta),
        target: target.total_cost
          ? formatMicroUSD(target.total_cost)
          : '未结算',
        color: deltaColor(delta.cost_delta, false),
      },
      {
        label: '总耗时',
        base: fmtDuration(base.total_latency_ms),
        delta: fmtDelta(delta.latency_delta_ms, 0, ' ms'),
        target: fmtDuration(target.total_latency_ms),
        color: deltaColor(delta.latency_delta_ms, false),
      },
    ];
  }, [compare]);

  return (
    <Drawer
      title="评测对比"
      open={!!baseRunId && !!targetRunId}
      width={1040}
      onClose={onClose}
      destroyOnHidden
    >
      {compareQuery.isLoading || !compare ? (
        compareQuery.isError ? (
          <div style={{ padding: 40 }}>
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <span style={{ fontSize: 12 }}>
                  对比失败：{(compareQuery.error as Error)?.message}
                </span>
              }
            />
          </div>
        ) : (
          <div style={{ padding: 40, textAlign: 'center' }}>
            <Spin />
          </div>
        )
      ) : (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginBottom: 12,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: 15, fontWeight: 600 }}>
              {compare.base.version}
            </span>
            <span style={{ color: 'var(--mc-text-tertiary)' }}>→</span>
            <span style={{ fontSize: 15, fontWeight: 600 }}>
              {compare.target.version}
            </span>
            <span style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}>
              对比 {cases.length} 条用例 · Δ 一律 对比 − 基线
            </span>
          </div>

          {/* 指标带：标签 | 基线 | Δ | 对比 */}
          <div className="cmp-metrics">
            <div className="cmp-metrics-head">
              <span />
              <span>基线</span>
              <span>Δ</span>
              <span>对比</span>
            </div>
            {metricRows.map((row) => (
              <div className="cmp-metrics-row" key={row.label}>
                <span className="cmp-metrics-label">{row.label}</span>
                <span className="cmp-metrics-value">{row.base}</span>
                <span
                  className="cmp-metrics-delta"
                  style={{ color: row.color }}
                >
                  {row.delta}
                </span>
                <span className="cmp-metrics-value">{row.target}</span>
              </div>
            ))}
          </div>

          {/* 变化分布：分段条 + 图例 */}
          {cases.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div className="dist-bar">
                {COUNT_ORDER.filter((item) => counts[item.key] > 0).map(
                  (item) => (
                    <div
                      key={item.key}
                      style={{
                        width: `${(counts[item.key] / cases.length) * 100}%`,
                        background: CHANGE_BAR_COLOR[item.change],
                      }}
                      title={`${item.label} ${counts[item.key]}`}
                    />
                  ),
                )}
              </div>
              <div className="dist-legend">
                {COUNT_ORDER.filter((item) => counts[item.key] > 0).map(
                  (item) => (
                    <span key={item.key}>
                      <span
                        className="dist-dot"
                        style={{ background: CHANGE_BAR_COLOR[item.change] }}
                      />
                      {item.label} {counts[item.key]}
                    </span>
                  ),
                )}
              </div>
            </div>
          )}

          <div style={{ marginBottom: 8 }}>
            <Select
              size="small"
              style={{ width: 160 }}
              value={filter}
              onChange={setFilter}
              options={CHANGE_FILTER_OPTIONS}
            />
          </div>

          {cases.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <span style={{ fontSize: 12 }}>两次 run 都没有 case 结果</span>
              }
              style={{ padding: '24px 0' }}
            />
          ) : (
            <Table
              size="small"
              rowKey="case_id"
              columns={columns}
              dataSource={shownCases}
              pagination={false}
              expandable={{
                expandedRowRender: (record) => (
                  <div style={{ display: 'flex', gap: 16 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="cmp-side-title">
                        基线 {compare.base.version}
                      </div>
                      <AnswerBlock result={record.base} />
                      {record.base?.chat_run_id && (
                        <TrajectorySpans runId={record.base.chat_run_id} />
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="cmp-side-title">
                        对比 {compare.target.version}
                      </div>
                      <AnswerBlock result={record.target} />
                      {record.target?.chat_run_id && (
                        <TrajectorySpans runId={record.target.chat_run_id} />
                      )}
                    </div>
                  </div>
                ),
                rowExpandable: (record) =>
                  !!record.base?.output ||
                  !!record.target?.output ||
                  !!record.base?.chat_run_id ||
                  !!record.target?.chat_run_id,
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
            变化按「是否通过」判定，分数差另列；error 计入未过 ·
            点开行首箭头看两侧回答与执行片段
          </div>
        </>
      )}
    </Drawer>
  );
}

/** 单侧回答块：空回答也给一句明确的话，不留空白格 */
function AnswerBlock({ result }: { result?: EvalResult }) {
  if (!result) {
    return (
      <div style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}>
        本次未执行该用例
      </div>
    );
  }
  if (!result.output) {
    return (
      <div style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}>
        无回答内容{result.reason ? `（${result.reason}）` : ''}
      </div>
    );
  }
  return (
    <pre
      style={{
        margin: '4px 0 8px',
        padding: 8,
        background: 'var(--mc-fill-quaternary)',
        borderRadius: 4,
        fontSize: 12,
        whiteSpace: 'pre-wrap',
        maxHeight: 240,
        overflow: 'auto',
      }}
    >
      {result.output}
    </pre>
  );
}
