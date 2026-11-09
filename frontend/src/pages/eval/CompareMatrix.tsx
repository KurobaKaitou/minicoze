import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Empty, Spin } from 'antd';
import { RightOutlined } from '@ant-design/icons';
import { evalRunApi } from '@/service/eval';
import type {
  EvalDatasetMode,
  EvalResult,
  EvalRetrievalHit,
  EvalRunCompare,
  EvalRunCompareCase,
  EvalRunCompareSide,
} from '@/service/eval';
import { StatusTag } from '@/components/StatusTag';
import { TrajectorySpans } from '@/pages/bot/ide/trajectory/TrajectorySpans';
import { formatMicroUSD } from '@/utils/format';
import {
  CHANGE_CHIPS,
  CHANGE_META,
  RESULT_STATUS,
  RUN_STATUS,
  countChanges,
  deltaColor,
  fmtDelta,
  fmtDuration,
  matchesChangeFilter,
} from './shared';
import type { ChangeFilter } from './shared';
import { fmtRate, GRADE_META, metricsOf, rankToneOf } from './metrics';

interface Props {
  baseRunId: string;
  targetRunId: string;
  mode: EvalDatasetMode;
  /** 点半版「详情」下钻到单用例；sideLabel 标注来源（基线 / 对比） */
  onOpenCase: (result: EvalResult, sideLabel?: string) => void;
}

/**
 * 对比抽屉 —— 「run 级结论 → 用例级定位 → 单用例深挖」三层漏斗。
 *
 * 顶部是镜像对比（左右对峙）：pass rate / 检索四指标画对称生长条
 * （基线从中央轴向左、对比向右），其余指标值贴中轴、Δ 徽标居中；
 * 指标区下一条六分类分布条，整场 diff 的形状一眼可见。
 * 下面是与实验记录同款的用例列表：收起时只显示基本信息
 * （输入 + 两版结果摘要 + Δ + 变化），点行展开左右对照卡，
 * 转好 / 转坏在对比半亮语义底色；半版内有回答并排对照与执行片段，
 * 点「详情」才开单侧全量抽屉。
 */

// ---------------- 顶部镜像对比 ----------------

/** Δ 徽标文本：值 + 单位 + 语义色，0 / 空值不制造噪音 */
function DeltaBadge({
  value,
  digits,
  suffix,
  prefix = '',
  improveGood,
}: {
  value: number | undefined;
  digits: number;
  suffix: string;
  /** 成本 Δ 这类要带货币符号的指标用 */
  prefix?: string;
  improveGood: boolean;
}) {
  return (
    <span
      className="vs-delta"
      style={{ color: deltaColor(value, improveGood) }}
    >
      {prefix}
      {fmtDelta(value, digits, suffix)}
    </span>
  );
}

/** 镜像条行：基线值+条（向左生长）| 中轴 Δ | 对比条（向右生长）+值。只用于 0~1 的比例指标 */
function ButterflyRow({
  label,
  hint,
  baseValue,
  targetValue,
  improveGood,
  digits = 1,
}: {
  label: string;
  hint?: string;
  baseValue: number | undefined;
  targetValue: number | undefined;
  improveGood: boolean;
  digits?: number;
}) {
  const delta =
    baseValue === undefined || targetValue === undefined
      ? undefined
      : (targetValue - baseValue) * 100;
  const pct = (v: number | undefined) =>
    v === undefined ? 0 : Math.round(Math.min(Math.max(v, 0), 1) * 100);
  return (
    <div className="vs-row vs-butterfly" title={hint}>
      <span className="vs-label">{label}</span>
      <span className="vs-value base">{fmtRate(baseValue, digits)}</span>
      <div className="vs-track base">
        <div className="vs-fill base" style={{ width: `${pct(baseValue)}%` }} />
      </div>
      <span className="vs-axis">
        <DeltaBadge
          value={delta}
          digits={digits === 3 ? 2 : 1}
          suffix="pp"
          improveGood={improveGood}
        />
      </span>
      <div className="vs-track target">
        <div
          className="vs-fill target"
          style={{ width: `${pct(targetValue)}%` }}
        />
      </div>
      <span className="vs-value target">{fmtRate(targetValue, digits)}</span>
    </div>
  );
}

/** 文本对称行：值贴中轴，无条形（均分 / 通过数 / 成本 / 耗时这类非比例指标） */
function TextRow({
  label,
  hint,
  baseText,
  targetText,
  delta,
  deltaDigits = 0,
  deltaSuffix = '',
  deltaPrefix = '',
  improveGood,
}: {
  label: string;
  hint?: string;
  baseText: string;
  targetText: string;
  delta: number | undefined;
  deltaDigits?: number;
  deltaSuffix?: string;
  deltaPrefix?: string;
  improveGood: boolean;
}) {
  return (
    <div className="vs-row vs-text" title={hint}>
      <span className="vs-label">{label}</span>
      <span className="vs-value base">{baseText}</span>
      <span className="vs-axis">
        <DeltaBadge
          value={delta}
          digits={deltaDigits}
          suffix={deltaSuffix}
          prefix={deltaPrefix}
          improveGood={improveGood}
        />
      </span>
      <span className="vs-value target">{targetText}</span>
    </div>
  );
}

/** 六分类分布条 + 图例：转好 / 转坏用语义色，其余中性档（一行里彩色 ≤ 2 的纪律） */
const DIST_SEGMENTS: Record<number, { label: string; color: string }> = {
  1: { label: '双过', color: 'var(--mc-text-tertiary)' },
  2: { label: '转好', color: 'var(--mc-success)' },
  3: { label: '转坏', color: 'var(--mc-error)' },
  4: { label: '双未过', color: 'var(--mc-fill-secondary)' },
  5: { label: '仅基线', color: 'var(--mc-border-strong)' },
  6: { label: '仅对比', color: 'var(--mc-blue)' },
};

function DistBar({ compare }: { compare: EvalRunCompare }) {
  const counts = compare.counts;
  const total = compare.cases.length;
  if (total === 0) return null;
  const byKind: Record<number, number> = {
    1: counts.both_passed,
    2: counts.improved,
    3: counts.regressed,
    4: counts.both_failed,
    5: counts.base_only,
    6: counts.target_only,
  };
  const segments = [1, 2, 3, 4, 5, 6].filter((kind) => (byKind[kind] ?? 0) > 0);
  return (
    <div className="vs-dist">
      <div className="vs-dist-bar">
        {segments.map((kind) => (
          <div
            key={kind}
            style={{
              width: `${((byKind[kind] ?? 0) / total) * 100}%`,
              background: DIST_SEGMENTS[kind].color,
            }}
            title={`${DIST_SEGMENTS[kind].label} ${byKind[kind]}`}
          />
        ))}
      </div>
      <div className="vs-dist-legend">
        {segments.map((kind) => (
          <span key={kind}>
            <span
              className="vs-dist-dot"
              style={{ background: DIST_SEGMENTS[kind].color }}
            />
            {DIST_SEGMENTS[kind].label} {byKind[kind]}
          </span>
        ))}
        <span>共 {total} 条</span>
      </div>
    </div>
  );
}

/** 顶部队伍：一侧行 = 方向标签 + 版本 + run 状态（compare 接口没有时间戳，不展示时间） */
function SideHead({
  side,
  prefix,
}: {
  side: EvalRunCompareSide;
  prefix: string;
}) {
  const statusMeta = side.status ? RUN_STATUS[side.status] : undefined;
  return (
    <div className={`vs-side ${prefix === '基线' ? 'base' : 'target'}`}>
      <span className="vs-side-title">
        {prefix} {sideIdentity(side)}
      </span>
      {side.status && (
        <StatusTag tone={statusMeta?.tone ?? 'neutral'} dot>
          {statusMeta?.label ?? side.status}
        </StatusTag>
      )}
    </div>
  );
}

/** 一侧的身份文本：检索 run 显示冻结的 k，对话 run 显示版本号 */
function sideIdentity(side: EvalRunCompareSide): string {
  return side.metric_k ? `k=${side.metric_k}` : side.version || '—';
}

function CompareSummary({
  compare,
  mode,
}: {
  compare: EvalRunCompare;
  mode: EvalDatasetMode;
}) {
  const k = compare.target.metric_k ?? compare.base.metric_k ?? 5;
  const delta = compare.delta;
  const isMode1 = mode === 1;

  return (
    <div className="compare-summary">
      {/* 身份行：哪侧是基线、哪侧是对比（Δ 一律 对比 − 基线，方向不可交换） */}
      <div className="vs-head">
        <SideHead side={compare.base} prefix="基线" />
        <span className="vs-head-mid">Δ = 对比 − 基线</span>
        <SideHead side={compare.target} prefix="对比" />
      </div>

      {/* 比例指标走镜像条：对话是 pass rate，检索是四指标 */}
      {isMode1 ? (
        <ButterflyRow
          label="pass rate"
          hint="通过用例 / 执行用例"
          baseValue={compare.base.pass_rate}
          targetValue={compare.target.pass_rate}
          improveGood
        />
      ) : (
        metricsOf(2, k).map((metric) => (
          <ButterflyRow
            key={metric.key}
            label={metric.label}
            hint={metric.hint}
            baseValue={
              compare.base[metric.key as keyof EvalRunCompareSide] as
                number | undefined
            }
            targetValue={
              compare.target[metric.key as keyof EvalRunCompareSide] as
                number | undefined
            }
            improveGood={metric.improveGood}
            digits={metric.key === 'mrr_at_k' ? 3 : 1}
          />
        ))
      )}

      {/* 非比例指标走文本对称行 */}
      {isMode1 && (
        <>
          <TextRow
            label="均分"
            hint="各判分器均分的用例均值"
            baseText={compare.base.avg_score?.toFixed(1) ?? '—'}
            targetText={compare.target.avg_score?.toFixed(1) ?? '—'}
            delta={delta.avg_score_delta}
            deltaDigits={1}
            improveGood
          />
          <TextRow
            label="通过"
            baseText={`${compare.base.case_passed ?? 0}/${compare.base.case_total ?? 0}`}
            targetText={`${compare.target.case_passed ?? 0}/${compare.target.case_total ?? 0}`}
            delta={
              (compare.target.case_passed ?? 0) -
              (compare.base.case_passed ?? 0)
            }
            improveGood
          />
          <TextRow
            label="成本"
            hint="成本仅在对话评测产生"
            baseText={
              compare.base.total_cost
                ? formatMicroUSD(compare.base.total_cost)
                : '—'
            }
            targetText={
              compare.target.total_cost
                ? formatMicroUSD(compare.target.total_cost)
                : '—'
            }
            delta={
              delta.cost_delta !== undefined
                ? delta.cost_delta / 1_000_000
                : undefined
            }
            deltaDigits={4}
            deltaPrefix="$"
            improveGood={false}
          />
          <TextRow
            label="耗时"
            hint="各 case 耗时之和"
            baseText={fmtDuration(compare.base.total_latency_ms)}
            targetText={fmtDuration(compare.target.total_latency_ms)}
            delta={
              delta.latency_delta_ms === undefined ||
              delta.latency_delta_ms === 0
                ? undefined
                : Number((delta.latency_delta_ms / 1000).toFixed(1))
            }
            deltaDigits={1}
            deltaSuffix="s"
            improveGood={false}
          />
        </>
      )}
      {!isMode1 && (
        <TextRow
          label="通过 / 命中"
          baseText={`${compare.base.case_passed ?? 0}/${compare.base.case_total ?? 0}`}
          targetText={`${compare.target.case_passed ?? 0}/${compare.target.case_total ?? 0}`}
          delta={
            (compare.target.case_passed ?? 0) - (compare.base.case_passed ?? 0)
          }
          improveGood
        />
      )}

      <DistBar compare={compare} />
    </div>
  );
}

// ---------------- 用例列表 ----------------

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
      {/* 顶部：镜像对比（基线向左、对比向右，Δ 居中）+ 六分类分布条 */}
      <CompareSummary compare={compare} mode={mode} />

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

      {/* 逐用例列表：收起显示基本信息，点行展开左右对照卡 */}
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
                <span title={changeMeta?.hint} className="diff-change">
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
                    sideLabel={`基线 ${mode === 2 ? `k=${k}` : baseVersion}`}
                    onOpen={onOpenCase}
                  />
                  <div className="diff-divider" aria-hidden="true" />
                  <DiffHalf
                    result={record.target}
                    caseInput={record.case_input}
                    mode={mode}
                    k={k}
                    sideLabel={`对比 ${mode === 2 ? `k=${k}` : targetVersion}`}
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

/**
 * 展开后的对照半版：标签 + 状态/分数主位 + 耗时/成本 + 回答并排对照 +
 * 执行片段折叠；点「详情」才开单侧全量抽屉（回答全文 / 判分依据 / 逐条命中）。
 * 半版本体不再整块可点：有了可滚动回答后，整块可点会误触。
 */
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
  const openDetail = () =>
    onOpen(
      { ...result, case_input: caseInput ?? result.case_input },
      sideLabel,
    );
  return (
    <div className={`diff-half${target ? ' target' : ''}`}>
      <div className="diff-half-label">
        <span>{sideLabel}</span>
        <button type="button" className="diff-half-detail" onClick={openDetail}>
          详情
          <RightOutlined style={{ fontSize: 10 }} />
        </button>
      </div>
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
        <div style={{ flex: 1 }} />
        {mode === 1 && (
          <span className="diff-half-meta">
            {fmtDuration(result.latency_ms)}
            {result.cost ? ` · ${formatMicroUSD(result.cost)}` : ''}
          </span>
        )}
      </div>
      <div className="diff-half-reason" title={result.reason}>
        {result.reason || '—'}
      </div>
      {mode === 1 && result.output && (
        <pre className="diff-half-answer">{result.output}</pre>
      )}
      {mode === 2 &&
        (result.retrieved && result.retrieved.length > 0 ? (
          <HitMiniList hits={result.retrieved} k={k} />
        ) : (
          <div className="diff-half-meta" style={{ marginTop: 6 }}>
            无命中快照；点「详情」看逐条命中
          </div>
        ))}
      {mode === 1 && result.chat_run_id && (
        <div className="diff-half-spans">
          <TrajectorySpans runId={result.chat_run_id} />
        </div>
      )}
    </div>
  );
}

/** 检索评测的行内命中对照：名次热力 + 切片 id + 分数 + 标注相关度（全量见详情抽屉） */
function HitMiniList({ hits, k }: { hits: EvalRetrievalHit[]; k: number }) {
  return (
    <div className="diff-half-hits">
      {hits.slice(0, k).map((hit, index) => {
        const grade =
          hit.grade !== undefined ? GRADE_META[hit.grade] : undefined;
        const relevant = hit.grade !== undefined && hit.grade >= 1;
        return (
          <div
            key={`${hit.slice_id}-${index}`}
            className="rank-hit-mini"
            title={`slice ${hit.slice_id}${hit.document_id ? ` · doc ${hit.document_id}` : ''}`}
          >
            <span
              className={`rank-chip ${rankToneOf(relevant ? index + 1 : 0)}`}
            >
              {index + 1}
            </span>
            <span className="rank-hit-mini-id">slice {hit.slice_id}</span>
            <div style={{ flex: 1 }} />
            {hit.score !== undefined && (
              <span className="rank-hit-mini-score">
                {hit.score.toFixed(3)}
              </span>
            )}
            <span className="rank-hit-mini-grade">
              {grade?.label ?? '未标注'}
            </span>
          </div>
        );
      })}
    </div>
  );
}
