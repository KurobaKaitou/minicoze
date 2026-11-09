import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Empty, Spin } from 'antd';
import { RightOutlined } from '@ant-design/icons';
import { evalRunApi } from '@/service/eval';
import type {
  EvalDatasetMode,
  EvalResult,
  EvalRunCompareCase,
} from '@/service/eval';
import { StatusTag } from '@/components/StatusTag';
import { formatMicroUSD } from '@/utils/format';
import {
  CHANGE_CHIPS,
  CHANGE_META,
  countChanges,
  deltaColor,
  fmtDelta,
  matchesChangeFilter,
  RESULT_STATUS,
} from './shared';
import type { ChangeFilter } from './shared';
import { fmtRate, metricsOf, rankToneOf } from './metrics';

interface Props {
  baseRunId: string;
  targetRunId: string;
  mode: EvalDatasetMode;
  /** 点半版下钻到单用例详情；sideLabel 标注来源（基线 / 对比） */
  onOpenCase: (result: EvalResult, sideLabel?: string) => void;
}

/** 顶部两栏指标对照里的一行 */
interface SummaryRow {
  key: string;
  label: string;
  hint?: string;
  base: string;
  delta: string;
  target: string;
  /** Δ 的语义色（成本正数更贵等） */
  deltaTone?: string;
}

/**
 * 对比抽屉 —— 顶部左右两栏的指标对照（基线一栏 / 对比一栏，中间 Δ），
 * 下面是和实验记录同款的展开式用例列表：收起时只显示基本信息
 * （输入 + 两版结果摘要 + Δ + 变化），点行展开左右对照卡片，
 * 发生变化的一侧亮语义底色（转好 = 成功、转坏 = 错误）。
 */
export function CompareMatrix({
  baseRunId,
  targetRunId,
  mode,
  onOpenCase,
}: Props) {
  // 默认看全部 —— 一进来就筛「转坏」会让人以为丢了别的用例
  const [filter, setFilter] = useState<ChangeFilter>('all');
  const [expandedIds, setExpandedIds] = useState<string[]>([]);

  const compareQuery = useQuery({
    queryKey: ['eval-run-compare', baseRunId, targetRunId],
    queryFn: () => evalRunApi.compareRuns(baseRunId, targetRunId),
    enabled: !!baseRunId && !!targetRunId,
  });
  const compare = compareQuery.data;
  const cases = useMemo(() => compare?.cases ?? [], [compare]);
  const shown = useMemo(
    () => cases.filter((item) => matchesChangeFilter(item.change, filter)),
    [cases, filter],
  );

  const counts = compare?.counts;
  const k = compare?.target.metric_k ?? compare?.base.metric_k ?? 5;
  const baseVersion = compare?.base.version ?? '';
  const targetVersion = compare?.target.version ?? '';
  const tableMetrics = metricsOf(mode, k);

  const toggleExpand = (caseId: string) => {
    setExpandedIds((prev) =>
      prev.includes(caseId)
        ? prev.filter((id) => id !== caseId)
        : [...prev, caseId],
    );
  };

  /** Δ：检索看名次差（名次越小越好），对话看分数差 */
  const renderDelta = (record: EvalRunCompareCase) => {
    if (mode === 2) {
      const baseRank = record.base?.hit_rank;
      const targetRank = record.target?.hit_rank;
      if (!baseRank || !targetRank) {
        return <span className="cell-muted">—</span>;
      }
      const diff = targetRank - baseRank;
      return (
        <span className="cell-delta" style={{ color: deltaColor(-diff) }}>
          {fmtDelta(diff, 0)}
        </span>
      );
    }
    return (
      <span
        className="cell-delta"
        style={{ color: deltaColor(record.score_delta) }}
      >
        {fmtDelta(record.score_delta, 0)}
      </span>
    );
  };

  /** 一侧版本收起时的摘要：状态 + 分数（检索是名次） */
  const briefOf = (result?: EvalResult) => {
    if (!result) return <span className="cell-muted">未执行</span>;
    if (mode === 2) {
      return (
        <span className={`rank-chip ${rankToneOf(result.hit_rank)}`}>
          {result.hit_rank === undefined
            ? '未标注'
            : result.hit_rank > 0
              ? result.hit_rank
              : '—'}
        </span>
      );
    }
    const statusMeta = RESULT_STATUS[result.status];
    return (
      <>
        <StatusTag tone={statusMeta?.tone ?? 'neutral'} dot>
          {statusMeta?.label ?? result.status}
        </StatusTag>
        <span className="diff-brief-score">{result.score}</span>
      </>
    );
  };

  /** 顶部两栏指标对照：各指标一行 = 标签 | 基线 | Δ | 对比 */
  const summaryRows: SummaryRow[] = useMemo(() => {
    if (!compare) return [];
    const rows: SummaryRow[] = tableMetrics.map((metric) => {
      const key = metric.key as keyof typeof compare.base;
      const baseValue = compare.base[key] as number | undefined;
      const targetValue = compare.target[key] as number | undefined;
      const delta =
        baseValue === undefined || targetValue === undefined
          ? undefined
          : targetValue - baseValue;
      // 均分是 0~100 的分数（不是比例）：直接展示原值，Δ 也已是分数点
      const isAvg = metric.key === 'avg_score';
      const fmtValue = (v: number | undefined) =>
        v === undefined
          ? '—'
          : isAvg
            ? v.toFixed(1)
            : fmtRate(v, metric.key === 'mrr_at_k' ? 3 : 1);
      const deltaInPoints =
        delta === undefined ? undefined : isAvg ? delta : delta * 100;
      return {
        key: metric.key,
        label: metric.label,
        hint: metric.hint,
        base: fmtValue(baseValue),
        delta: fmtDelta(deltaInPoints, metric.key === 'mrr_at_k' ? 2 : 1, 'pp'),
        target: fmtValue(targetValue),
        deltaTone: deltaColor(deltaInPoints, metric.improveGood),
      };
    });
    rows.push({
      key: 'passed',
      label: '通过 / 命中',
      base: `${compare.base.case_passed ?? 0}/${compare.base.case_total ?? 0}`,
      delta: fmtDelta(
        (compare.target.case_passed ?? 0) - (compare.base.case_passed ?? 0),
        0,
      ),
      target: `${compare.target.case_passed ?? 0}/${compare.target.case_total ?? 0}`,
    });
    rows.push({
      key: 'cost',
      label: '成本',
      hint: '成本仅在对话评测产生',
      base: compare.base.total_cost
        ? formatMicroUSD(compare.base.total_cost)
        : '—',
      delta: compare.delta.cost_delta
        ? `${compare.delta.cost_delta > 0 ? '+' : '-'}${formatMicroUSD(Math.abs(compare.delta.cost_delta))}`
        : '—',
      target: compare.target.total_cost
        ? formatMicroUSD(compare.target.total_cost)
        : '—',
      deltaTone: deltaColor(compare.delta.cost_delta, false),
    });
    return rows;
  }, [compare, tableMetrics]);

  if (compareQuery.isLoading) {
    return (
      <div style={{ padding: '48px 0', textAlign: 'center' }}>
        <Spin />
      </div>
    );
  }
  if (compareQuery.isError || !compare) {
    return (
      <div style={{ padding: '32px 0' }}>
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            <span style={{ fontSize: 12 }}>
              对比失败：{(compareQuery.error as Error)?.message ?? '未知错误'}
            </span>
          }
        />
      </div>
    );
  }

  return (
    <>
      {/* 顶部：左右两栏指标对照（基线 | Δ | 对比） */}
      <div className="compare-summary">
        <div className="cs-row cs-head-row">
          <span className="cs-label" />
          <span className="cs-col-title cs-value">基线 {baseVersion}</span>
          <span className="cs-delta cs-head-delta">Δ</span>
          <span className="cs-col-title cs-value">对比 {targetVersion}</span>
        </div>
        {summaryRows.map((row) => (
          <div className="cs-row" key={row.key} title={row.hint}>
            <span className="cs-label">{row.label}</span>
            <span className="cs-value">{row.base}</span>
            <span
              className="cs-delta"
              style={{ color: row.deltaTone }}
            >
              {row.delta}
            </span>
            <span className="cs-value">{row.target}</span>
          </div>
        ))}
      </div>

      {/* 筛选 chips：计数印在 chip 上，计数即筛选 */}
      <div className="matrix-chips">
        {CHANGE_CHIPS.map((chip) => {
          const count = counts ? countChanges(counts, chip.kinds) : 0;
          return (
            <button
              key={chip.value}
              type="button"
              className={`matrix-chip${filter === chip.value ? ' active' : ''}`}
              disabled={count === 0}
              onClick={() => setFilter(chip.value)}
            >
              {chip.label}
              <span className="matrix-chip-count">{count}</span>
            </button>
          );
        })}
        <div style={{ flex: 1 }} />
        <span className="matrix-sub">
          Δ 一律 对比 − 基线；展开用例看两版对照
        </span>
      </div>

      {/* 逐用例列表：收起显示基本信息，点行展开左右对照卡片 */}
      <div className="diff-list">
        {shown.map((record) => {
          const changeMeta = CHANGE_META[record.change];
          const isExpanded = expandedIds.includes(record.case_id);
          // 变化发生在对比侧：转好亮成功底、转坏亮错误底，其余保持安静
          const toneClass =
            record.change === 2
              ? ' improved'
              : record.change === 3
                ? ' regressed'
                : '';
          return (
            <div key={record.case_id} className="diff-case">
              <div
                className="diff-case-head"
                onClick={() => toggleExpand(record.case_id)}
              >
                <span
                  className="diff-case-input"
                  title={record.case_input || `用例 #${record.case_id}`}
                >
                  {record.case_input || `用例 #${record.case_id}`}
                </span>
                <span className="diff-brief">{briefOf(record.base)}</span>
                <RightOutlined className="diff-brief-arrow" />
                <span className="diff-brief">{briefOf(record.target)}</span>
                {renderDelta(record)}
                <span title={changeMeta?.hint}>
                  <StatusTag tone={changeMeta?.tone ?? 'neutral'}>
                    {changeMeta?.label ?? record.change}
                  </StatusTag>
                </span>
                <button
                  type="button"
                  className={`run-expand${isExpanded ? ' open' : ''}`}
                  aria-label={isExpanded ? '收起对照详情' : '展开对照详情'}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(record.case_id);
                  }}
                >
                  <RightOutlined style={{ fontSize: 11 }} />
                </button>
              </div>
              {isExpanded && (
                <div className={`diff-halves${toneClass}`}>
                  <DiffHalf
                    result={record.base}
                    caseInput={record.case_input}
                    mode={mode}
                    k={k}
                    sideLabel={`基线 ${baseVersion}`}
                    onOpen={onOpenCase}
                  />
                  <div className="diff-divider" aria-hidden="true" />
                  <DiffHalf
                    result={record.target}
                    caseInput={record.case_input}
                    mode={mode}
                    k={k}
                    sideLabel={`对比 ${targetVersion}`}
                    onOpen={onOpenCase}
                    target
                  />
                </div>
              )}
            </div>
          );
        })}
        {shown.length === 0 && (
          <div className="matrix-empty" style={{ padding: '12px 14px' }}>
            这组筛选下没有用例；点上方 chip 切换
          </div>
        )}
      </div>
    </>
  );
}

/** 展开后的对照半版：标签 + 状态/分数主位 + 依据；可单独点开详情 */
function DiffHalf({
  result,
  caseInput,
  mode,
  k,
  sideLabel,
  onOpen,
  target = false,
}: {
  result?: EvalResult;
  /** compare 接口的 case_input 在 case 级字段上，点开时并入结果（抽屉显示完整问题） */
  caseInput?: string;
  mode: EvalDatasetMode;
  k: number;
  sideLabel: string;
  onOpen: (result: EvalResult, sideLabel?: string) => void;
  /** 对比侧：发生变化时整半亮语义底色 */
  target?: boolean;
}) {
  if (!result) {
    return (
      <div className={`diff-half muted${target ? ' target' : ''}`}>
        <div className="diff-half-label">{sideLabel}</div>
        <div className="diff-half-main">
          <span className="cell-muted">未执行</span>
        </div>
        <div className="diff-half-reason">—</div>
      </div>
    );
  }
  const statusMeta = RESULT_STATUS[result.status];
  return (
    <div
      className={`diff-half${target ? ' target' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen({ ...result, case_input: caseInput ?? result.case_input }, sideLabel);
      }}
    >
      <div className="diff-half-label">{sideLabel}</div>
      <div className="diff-half-main">
        {mode === 2 ? (
          <>
            <span className={`rank-chip ${rankToneOf(result.hit_rank)}`}>
              {result.hit_rank === undefined
                ? '未标注'
                : result.hit_rank > 0
                  ? result.hit_rank
                  : '—'}
            </span>
            {result.ndcg !== undefined && (
              <span className="diff-half-num">
                nDCG {result.ndcg.toFixed(3)} · top{k}
              </span>
            )}
          </>
        ) : (
          <>
            <StatusTag tone={statusMeta?.tone ?? 'neutral'} dot>
              {statusMeta?.label ?? result.status}
            </StatusTag>
            <span className="diff-score">{result.score}</span>
          </>
        )}
      </div>
      <div className="diff-half-reason" title={result.reason}>
        {result.reason || '—'}
      </div>
    </div>
  );
}
