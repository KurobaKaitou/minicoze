import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Drawer,
  Empty,
  Popconfirm,
  Select,
  Tooltip,
  message,
} from 'antd';
import {
  PlayCircleOutlined,
  ReloadOutlined,
  RightOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import { StatusTag } from '@/components/StatusTag';
import { EVAL_TARGET, evalRetrievalApi, evalRunApi } from '@/service/eval';
import type { EvalDataset, EvalResult, EvalRun } from '@/service/eval';
import { modelApi } from '@/service/model';
import { formatMicroUSD, formatTime } from '@/utils/format';
import { CompareMatrix } from './CompareMatrix';
import type { MetricDef } from './metrics';
import {
  fmtRate,
  kOf,
  metricValueOf,
  metricsOf,
  modeOf,
  rankToneOf,
} from './metrics';
import {
  RUN_STATUS,
  RESULT_STATUS,
  fmtDuration,
  isActiveRun,
  isTerminalRun,
} from './shared';

interface Props {
  dataset: EvalDataset;
  /** 点某条用例结果 → 开唯一的详情抽屉（sideLabel 由对比抽屉传入） */
  onOpenCase: (result: EvalResult, sideLabel?: string) => void;
}

/**
 * 实验（Experiments）面板 —— 评测页的主视图。
 *
 * 自上而下：启动条（参数 + 运行）→ 实验记录（定制行列表：勾选对比、运行中可取消、
 * 展开看逐 case 结果）。勾选两个终态实验后，分节头上的「对比」按钮点亮，
 * 点击从右侧弹出对比抽屉。不用 antd Table：行内的「版本 / 状态 / 指标组 / 时间」
 * 是按扫描顺序排布的块，表格线反而是噪音。
 */
export function ExperimentsPanel({ dataset, onOpenCase }: Props) {
  const queryClient = useQueryClient();
  const mode = modeOf(dataset.mode);
  /** 目标是工作流：版本选择换成「使用当前已发布版本」 */
  const isWorkflow =
    (dataset.target_type ?? EVAL_TARGET.AGENT) === EVAL_TARGET.WORKFLOW;

  const [versionId, setVersionId] = useState('');
  const [judgeModelId, setJudgeModelId] = useState('');
  const [topK, setTopK] = useState(10);
  const [metricK, setMetricK] = useState(5);
  const [selected, setSelected] = useState<string[]>([]);
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  /** 抽屉里固定的对比对：点按钮时快照，之后改勾选不影响已打开的抽屉 */
  const [comparePair, setComparePair] = useState<{
    base: string;
    target: string;
  } | null>(null);

  /** 与页级 KPI 带共享同一份缓存；轮询由页级负责，这里不重复开 */
  const runsQuery = useQuery({
    queryKey: ['eval-runs', dataset.id],
    queryFn: () => evalRunApi.listRuns(dataset.id),
    enabled: !!dataset.id,
  });
  const runs = useMemo(() => runsQuery.data ?? [], [runsQuery.data]);

  const versionsQuery = useQuery({
    queryKey: ['eval-versions', dataset.agent_id],
    queryFn: () => evalRunApi.listVersions(dataset.agent_id),
    enabled: mode === 1 && !isWorkflow && !!dataset.agent_id,
  });
  const versions = versionsQuery.data ?? [];

  const modelsQuery = useQuery({
    queryKey: ['eval-judge-models'],
    queryFn: modelApi.list,
    enabled: mode === 1,
  });
  const judgeModelOptions = (modelsQuery.data ?? [])
    .filter((m) => m.type === 0 && m.status === 1)
    .sort((a, b) => a.display_name.localeCompare(b.display_name, 'zh'));

  const startMutation = useMutation({
    mutationFn: () => {
      if (mode === 2) {
        return evalRetrievalApi.createRun({
          dataset_id: dataset.id,
          retrieval: { top_k: topK, k: metricK },
        });
      }
      return evalRunApi.createRun({
        dataset_id: dataset.id,
        // 工作流数据集没有 agent version：thrift i64 不接受空串，传 "0"，后端按 target_type 忽略
        version_id: versionId || '0',
        judge_model_id: judgeModelId || undefined,
      });
    },
    onSuccess: (run) => {
      queryClient.invalidateQueries({ queryKey: ['eval-runs', dataset.id] });
      message.success(mode === 2 ? '检索评测已启动' : '评测已启动');
      setSelected((prev) => prev.filter((id) => id !== run.id));
    },
    onError: (e: Error) => message.error(e.message),
  });

  const cancelMutation = useMutation({
    mutationFn: (runId: string) => evalRunApi.cancelRun(runId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['eval-runs', dataset.id] });
      message.success('已请求取消');
    },
    onError: (e: Error) => message.error(e.message),
  });

  /** 勾选：只允许终态，最多两个（对比接口是 pair 语义） */
  const toggleSelect = (runId: string) => {
    setSelected((prev) => {
      if (prev.includes(runId)) return prev.filter((id) => id !== runId);
      if (prev.length >= 2) {
        message.info('最多选两个实验对比');
        return prev;
      }
      return [...prev, runId];
    });
  };

  const toggleExpand = (runId: string) => {
    setExpandedIds((prev) =>
      prev.includes(runId)
        ? prev.filter((id) => id !== runId)
        : [...prev, runId],
    );
  };

  /** 勾选中的实验（行高亮与对比按钮的依据）；base = created_at 较早的那次 */
  const selectedPair = useMemo(() => {
    if (selected.length !== 2) return null;
    const picked = runs
      .filter((run) => selected.includes(run.id))
      .sort((a, b) => a.created_at - b.created_at);
    if (picked.length !== 2) return null;
    return { base: picked[0].id, target: picked[1].id };
  }, [runs, selected]);

  /** 点「对比」：把当前勾选对快照进抽屉 */
  const openCompare = () => {
    if (selectedPair) setComparePair(selectedPair);
  };

  /** 抽屉标题需要版本号与用例数；与 CompareMatrix 共享同一份 compare 缓存 */
  const drawerCompareQuery = useQuery({
    queryKey: ['eval-run-compare', comparePair?.base, comparePair?.target],
    queryFn: () =>
      evalRunApi.compareRuns(comparePair!.base, comparePair!.target),
    enabled: !!comparePair,
  });

  /** 指标标签的 k：所有已冻结 run 同 k 时用真值，否则用本次要跑的 k */
  const labelK = useMemo(() => {
    const ks = new Set(
      runs
        .filter((run) => run.metric_k !== undefined)
        .map((run) => run.metric_k as number),
    );
    return ks.size === 1 ? [...ks][0] : metricK;
  }, [runs, metricK]);
  const metricDefs = metricsOf(mode, labelK);

  // 检索评测不需要版本；工作流数据集的版本由后端取「当前已发布版本」
  const canStart = mode === 2 || isWorkflow ? true : !!versionId;

  return (
    <div>
      {/* 启动条：参数与主操作聚在一处 */}
      <div className="eval-launch">
        <span className="eval-launch-label">运行新实验</span>
        {mode === 2 ? (
          <>
            <Select
              size="small"
              style={{ width: 150 }}
              value={topK}
              onChange={setTopK}
              options={[5, 10, 20, 50].map((v) => ({
                value: v,
                label: `检索深度 top ${v}`,
              }))}
            />
            <Select
              size="small"
              style={{ width: 110 }}
              value={metricK}
              onChange={setMetricK}
              options={[3, 5, 10].map((v) => ({
                value: v,
                label: `指标 k=${v}`,
              }))}
            />
          </>
        ) : (
          <>
            {isWorkflow ? (
              <Tooltip title="工作流数据集只用它的已发布版本；发布新版本后，历史实验的口径不受影响">
                <span className="text-tertiary" style={{ fontSize: 12 }}>
                  使用当前已发布版本
                </span>
              </Tooltip>
            ) : (
              <Select
                size="small"
                style={{ width: 240 }}
                placeholder="选择已发布版本"
                value={versionId || undefined}
                loading={versionsQuery.isLoading}
                onChange={setVersionId}
                options={versions.map((item) => ({
                  value: item.version_id,
                  label: `${item.version}${item.name ? ` · ${item.name}` : ''}${item.online ? '（线上）' : ''}`,
                }))}
                notFoundContent={
                  <span style={{ fontSize: 12 }}>该智能体还没有已发布版本</span>
                }
              />
            )}
            <Select
              size="small"
              style={{ width: 220 }}
              placeholder="judge 模型（选填，llm_judge 用）"
              value={judgeModelId || undefined}
              allowClear
              loading={modelsQuery.isLoading}
              onChange={(v) => setJudgeModelId(v ?? '')}
              options={judgeModelOptions.map((m) => ({
                value: m.model_id,
                label: `${m.display_name}${m.provider_name ? `（${m.provider_name}）` : ''}`,
              }))}
              notFoundContent={
                <span style={{ fontSize: 12 }}>
                  没有启用的 LLM，请先到模型服务接入
                </span>
              }
            />
          </>
        )}
        <Tooltip title={canStart ? undefined : '先选择要评测的已发布版本'}>
          <span style={{ display: 'inline-flex' }}>
            <Button
              size="small"
              type="primary"
              icon={<PlayCircleOutlined />}
              disabled={!canStart}
              loading={startMutation.isPending}
              onClick={() => startMutation.mutate()}
            >
              运行评测
            </Button>
          </span>
        </Tooltip>
      </div>

      {/* 实验记录 */}
      <div className="eval-section-head">
        <span className="eval-section-title">实验记录</span>
        {runs.length > 0 && (
          <span className="eval-section-sub">共 {runs.length} 个</span>
        )}
        <div style={{ flex: 1 }} />
        <Tooltip title={selectedPair ? undefined : '勾选两个终态实验后可对比'}>
          <span style={{ display: 'inline-flex', marginRight: 8 }}>
            <Button
              size="small"
              type="primary"
              icon={<SwapOutlined />}
              disabled={!selectedPair}
              onClick={openCompare}
            >
              对比
            </Button>
          </span>
        </Tooltip>
        <Button
          size="small"
          icon={<ReloadOutlined />}
          onClick={() => runsQuery.refetch()}
          loading={runsQuery.isFetching}
        >
          刷新
        </Button>
      </div>

      {runs.length === 0 ? (
        <div className="run-list">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <span style={{ fontSize: 12 }}>
                {mode === 2
                  ? '还没有实验；检索评测只跑召回，不消耗 token'
                  : '还没有实验；评测跑在不可变的已发布版本上'}
              </span>
            }
            style={{ padding: '36px 0' }}
          />
        </div>
      ) : (
        <div className="run-list">
          {runs.map((run) => {
            const isSelected = selected.includes(run.id);
            const isExpanded = expandedIds.includes(run.id);
            const active = isActiveRun(run.status);
            const statusMeta =
              RUN_STATUS[run.status as keyof typeof RUN_STATUS];
            return (
              <div
                key={run.id}
                className={`run-item${isSelected ? ' selected' : ''}`}
              >
                <div
                  className="run-item-main"
                  onClick={() => toggleExpand(run.id)}
                >
                  <input
                    type="checkbox"
                    className="run-check"
                    aria-label="选择该实验用于对比"
                    title={
                      isTerminalRun(run.status)
                        ? '勾选该实验用于对比'
                        : '只有终态实验能加入对比'
                    }
                    checked={isSelected}
                    disabled={!isTerminalRun(run.status)}
                    onChange={(e) => {
                      e.stopPropagation();
                      toggleSelect(run.id);
                    }}
                    onClick={(e) => e.stopPropagation()}
                  />
                  <div className="run-id">
                    <div className="run-version">
                      {mode === 2 ? `检索 k=${kOf(run)}` : run.version}
                    </div>
                    {run.status === 4 && run.failed_reason && (
                      <div className="run-failreason" title={run.failed_reason}>
                        {run.failed_reason}
                      </div>
                    )}
                  </div>
                  <div className="run-status">
                    <StatusTag tone={statusMeta?.tone ?? 'neutral'} dot>
                      {statusMeta?.label ?? run.status}
                    </StatusTag>
                  </div>
                  <div className="run-metrics">
                    {metricDefs.map((def) => (
                      <RunMetric key={def.key} def={def} run={run} />
                    ))}
                    {mode === 1 && (
                      <div className="run-metric">
                        <span className="run-metric-label">通过</span>
                        <span className="run-metric-value">
                          {run.case_passed ?? 0}/{run.case_total ?? 0}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="run-meta">
                    <span className="run-duration">
                      {run.started_at && run.completed_at
                        ? fmtDuration(run.completed_at - run.started_at)
                        : '—'}
                    </span>
                    <span className="run-time">
                      {formatTime(run.created_at)}
                    </span>
                  </div>
                  <div
                    className="run-actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {active && (
                      <Popconfirm
                        title="取消这个实验？"
                        description="已跑完的用例结果会保留"
                        okText="取消实验"
                        cancelText="继续跑"
                        onConfirm={() => cancelMutation.mutate(run.id)}
                      >
                        <Button
                          type="text"
                          size="small"
                          danger
                          loading={
                            cancelMutation.isPending &&
                            cancelMutation.variables === run.id
                          }
                        >
                          取消
                        </Button>
                      </Popconfirm>
                    )}
                    <button
                      type="button"
                      className={`run-expand${isExpanded ? ' open' : ''}`}
                      aria-label={isExpanded ? '收起用例结果' : '展开用例结果'}
                      onClick={() => toggleExpand(run.id)}
                    >
                      <RightOutlined style={{ fontSize: 11 }} />
                    </button>
                  </div>
                </div>
                {isExpanded && (
                  <RunCases run={run} mode={mode} onOpenCase={onOpenCase} />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 对比抽屉：内容是指标 Δ 带 + 筛选 chips + 逐用例矩阵 */}
      <Drawer
        title={
          drawerCompareQuery.data
            ? `对比 ${drawerCompareQuery.data.base.version} → ${drawerCompareQuery.data.target.version} · ${drawerCompareQuery.data.cases.length} 条用例`
            : '实验对比'
        }
        open={!!comparePair}
        width={960}
        onClose={() => setComparePair(null)}
        destroyOnHidden
      >
        {comparePair && (
          <CompareMatrix
            baseRunId={comparePair.base}
            targetRunId={comparePair.target}
            mode={mode}
            onOpenCase={onOpenCase}
          />
        )}
      </Drawer>
    </div>
  );
}

/** 行内的单个指标：小标签 + 数值；pass rate 附带迷你占比条（行里唯一的图形表达） */
function RunMetric({ def, run }: { def: MetricDef; run: EvalRun }) {
  const isAvg = def.key === 'avg_score';
  const isPassRate = def.key === 'pass_rate';
  const value = metricValueOf(run, def.key);
  return (
    <div className="run-metric" title={def.hint}>
      <span className="run-metric-label">{def.label}</span>
      <span className="run-metric-line">
        <span className="run-metric-value">
          {isAvg
            ? run.avg_score === undefined
              ? '—'
              : run.avg_score.toFixed(1)
            : value === undefined
              ? '—'
              : fmtRate(value, def.key === 'mrr_at_k' ? 3 : 1)}
        </span>
        {isPassRate && value !== undefined && (
          <span className="run-metric-bar" aria-hidden="true">
            <span
              style={{
                width: `${Math.round(Math.min(Math.max(value, 0), 1) * 100)}%`,
              }}
            />
          </span>
        )}
      </span>
    </div>
  );
}

/**
 * 展开区：该实验的逐 case 结果（轻量行列表，点行开详情抽屉）。
 * 对话评测：输入 / 状态圆点 + 分数 / 理由 / 耗时 / 成本；
 * 检索评测：输入 / 名次热力 / nDCG / 理由 / 耗时。
 */
function RunCases({
  run,
  mode,
  onOpenCase,
}: {
  run: EvalRun;
  mode: 1 | 2;
  onOpenCase: (result: EvalResult, sideLabel?: string) => void;
}) {
  const detailQuery = useQuery({
    queryKey: ['eval-run-detail', run.id],
    queryFn: () => evalRunApi.getRun(run.id),
  });
  const results = detailQuery.data?.results ?? [];

  return (
    <div className="run-cases">
      <div className="run-cases-head">
        <span className="run-cases-title">用例结果</span>
        {results.length > 0 && (
          <span className="run-cases-count">{results.length}</span>
        )}
        {detailQuery.isLoading && (
          <span className="run-cases-title">加载中…</span>
        )}
      </div>
      {results.map((record) => {
        const statusMeta = RESULT_STATUS[record.status];
        return (
          <div
            key={record.id}
            className="run-case-row"
            onClick={() => onOpenCase(record)}
          >
            <span
              className="run-case-input"
              title={record.case_input || `用例 #${record.case_id}`}
            >
              {record.case_input || `用例 #${record.case_id}`}
            </span>
            <span className="run-case-state">
              {mode === 2 ? (
                <>
                  <span className={`rank-chip ${rankToneOf(record.hit_rank)}`}>
                    {record.hit_rank === undefined
                      ? '未标注'
                      : record.hit_rank > 0
                        ? record.hit_rank
                        : '—'}
                  </span>
                  {record.ndcg !== undefined && (
                    <span className="run-case-ndcg">
                      nDCG {record.ndcg.toFixed(3)}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <StatusTag tone={statusMeta?.tone ?? 'neutral'} dot>
                    {statusMeta?.label ?? record.status}
                  </StatusTag>
                  <span className="run-case-score">{record.score}</span>
                </>
              )}
            </span>
            <span className="run-case-reason" title={record.reason}>
              {record.reason || '—'}
            </span>
            <span className="run-case-dur">
              {fmtDuration(record.latency_ms)}
            </span>
            {mode === 1 && (
              <span className="run-case-cost">
                {record.cost ? formatMicroUSD(record.cost) : '—'}
              </span>
            )}
          </div>
        );
      })}
      {results.length === 0 && !detailQuery.isLoading && (
        <div className="run-cases-title" style={{ padding: '4px 0 2px' }}>
          这次没有留下用例结果
        </div>
      )}
    </div>
  );
}
