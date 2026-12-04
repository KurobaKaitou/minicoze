import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Segmented, Select, message } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatusTag } from '@/components/StatusTag';
import { botApi } from '@/service/bot';
import { EVAL_TARGET, evalApi, evalRunApi } from '@/service/eval';
import type {
  EvalDataset,
  EvalDatasetMode,
  EvalResult,
  EvalRun,
} from '@/service/eval';
import { knowledgeApi } from '@/service/knowledge';
import { workflowApi } from '@/service/workflow';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';
import { CaseDetailDrawer } from './CaseDetailDrawer';
import { CasePanel } from './CasePanel';
import { DatasetList } from './DatasetList';
import type { DatasetFormValues } from './DatasetList';
import { ExperimentsPanel } from './ExperimentsPanel';
import { MODE_META, fmtRate, kOf, modeOf } from './metrics';
import { isActiveRun, runLabel } from './shared';

/** 详情状态：结果 + 可选来源标签（基线 v3 / 对比 v5，从对比矩阵进入时带） */
interface CaseDetail {
  result: EvalResult;
  sideLabel?: string;
}

/**
 * KPI 带：最新完成实验的指标 + 一行注脚。
 * 只认 status=3 的实验 —— 失败/取消的半截数不冒充指标（评测纪律）。
 */
function DatasetKpi({
  mode,
  runs,
}: {
  mode: EvalDatasetMode;
  runs: EvalRun[];
}) {
  const completed = runs.filter((run) => run.status === 3);
  const latest =
    completed.length > 0
      ? completed.reduce((a, b) =>
          (b.completed_at ?? 0) >= (a.completed_at ?? 0) ? b : a,
        )
      : null;

  if (!latest) {
    return (
      <div className="eval-kpi-empty">
        还没有完成的实验；在下方配置参数跑一次，这里会显示最新指标
      </div>
    );
  }

  const k = kOf(latest);
  const items =
    mode === 2
      ? [
          { label: `hit@${k}`, value: fmtRate(latest.hit_at_k) },
          { label: `MRR@${k}`, value: fmtRate(latest.mrr_at_k, 3) },
          { label: `recall@${k}`, value: fmtRate(latest.recall_at_k) },
          { label: `nDCG@${k}`, value: fmtRate(latest.ndcg_at_k, 3) },
        ]
      : [
          { label: 'pass rate', value: fmtRate(latest.pass_rate) },
          {
            label: '均分',
            value:
              latest.avg_score === undefined
                ? '—'
                : latest.avg_score.toFixed(1),
          },
          {
            label: '通过',
            value: `${latest.case_passed ?? 0}/${latest.case_total ?? 0}`,
          },
        ];

  return (
    <div className="eval-kpi">
      {items.map((item) => (
        <div className="eval-kpi-item" key={item.label}>
          <div className="eval-kpi-label">{item.label}</div>
          <div className="eval-kpi-value">{item.value}</div>
        </div>
      ))}
      <div className="eval-kpi-note">
        最近完成 {runLabel(latest, mode)} ·{' '}
        {formatTime(latest.completed_at ?? latest.created_at)}
        {completed.length < runs.length
          ? ` · ${runs.length} 个实验中 ${completed.length} 个完成`
          : ` · 共 ${runs.length} 个实验`}
      </div>
    </div>
  );
}

/**
 * 评测页。
 *
 * 结构（重设计）：左列数据集（按类型分组）｜右侧「数据集上下文卡 + 实验 / 用例」。
 *  - 数据集类型即评测模式：对话评测（端到端跑 agent 版本，判分看回答）/
 *    检索评测（只跑召回，算 hit@k / MRR@k / recall@k / nDCG@k）
 *  - 上下文卡带 KPI 带：最新完成实验的指标一目了然
 *  - 实验是主视图：勾两个终态实验原地展开对比矩阵
 *  - 全页只有一个抽屉：单用例详情（输入 / 输出或命中列表 / 理由 / 执行片段）
 */
export default function EvalPage() {
  const space = useSpaceStore((s) => s.currentSpace);
  const spaceId = space?.space_id ? String(space.space_id) : '';
  const queryClient = useQueryClient();

  const [agentId, setAgentId] = useState('');
  const [datasetId, setDatasetId] = useState('');
  const [tab, setTab] = useState<'experiments' | 'cases'>('experiments');
  const [detail, setDetail] = useState<CaseDetail | null>(null);

  const openCase = (result: EvalResult, sideLabel?: string) =>
    setDetail({ result, sideLabel });

  const { data: bots = [] } = useQuery({
    queryKey: ['eval-bots', spaceId],
    queryFn: () => botApi.list(spaceId),
    enabled: !!spaceId,
  });
  const effectiveAgentId = agentId || bots[0]?.agent_id || '';

  const datasetsQuery = useQuery({
    queryKey: ['eval-datasets', spaceId, effectiveAgentId],
    queryFn: () => evalApi.listDatasets(spaceId, effectiveAgentId || undefined),
    enabled: !!spaceId && !!effectiveAgentId,
  });
  const datasets = useMemo(
    () => datasetsQuery.data ?? [],
    [datasetsQuery.data],
  );

  /** 检索评测建库时要选知识库 */
  const knowledgeQuery = useQuery({
    queryKey: ['eval-knowledge-options', spaceId],
    queryFn: () => knowledgeApi.list(spaceId),
    enabled: !!spaceId,
  });

  /** 建库时可选「评测哪个工作流」；未发布的也能选，启动评测时后端会拦 */
  const workflowsQuery = useQuery({
    queryKey: ['eval-workflow-options', spaceId],
    queryFn: () => workflowApi.list(spaceId),
    enabled: !!spaceId,
  });

  const currentDataset = useMemo(
    () => datasets.find((item) => item.id === datasetId) ?? null,
    [datasets, datasetId],
  );
  const mode = modeOf(currentDataset?.mode);

  /**
   * runs 查询在页级：KPI 带、视图切换计数与实验表共享同一份缓存。
   * 只在有进行中的实验时才开 5s 轮询，全部终态即停。
   */
  const runsQuery = useQuery({
    queryKey: ['eval-runs', datasetId],
    queryFn: () => evalRunApi.listRuns(datasetId),
    enabled: !!datasetId,
    refetchInterval: (query) =>
      (query.state.data ?? []).some((run) => isActiveRun(run.status))
        ? 5000
        : false,
  });
  const runs = useMemo(() => runsQuery.data ?? [], [runsQuery.data]);

  const saveDatasetMutation = useMutation({
    mutationFn: ({
      values,
      editing,
    }: {
      values: DatasetFormValues;
      editing: EvalDataset | null;
    }) => {
      if (editing) {
        return evalApi.updateDataset({
          dataset_id: editing.id,
          name: values.name,
          description: values.description,
          mode: values.mode,
          knowledge_ids: values.knowledge_ids,
        });
      }
      const isWorkflow = values.target_type === EVAL_TARGET.WORKFLOW;
      return evalApi.createDataset({
        space_id: spaceId,
        // 目标是工作流时没有智能体：agent_id 留空（两者语义互斥）
        agent_id: isWorkflow ? '' : effectiveAgentId,
        name: values.name,
        description: values.description,
        mode: values.mode,
        knowledge_ids: values.knowledge_ids,
        target_type: values.target_type,
        workflow_id: isWorkflow ? values.workflow_id : undefined,
      });
    },
    onSuccess: (data, { editing }) => {
      queryClient.invalidateQueries({ queryKey: ['eval-datasets'] });
      message.success(editing ? '数据集已保存' : '数据集已创建');
      if (data?.id) setDatasetId(data.id);
    },
    onError: (e: Error) => message.error(e.message),
  });

  const deleteDatasetMutation = useMutation({
    mutationFn: (id: string) => evalApi.deleteDataset(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['eval-datasets'] });
      setDatasetId('');
      message.success('数据集已删除');
    },
    onError: (e: Error) => message.error(e.message),
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['eval-datasets'] });
    queryClient.invalidateQueries({ queryKey: ['eval-cases'] });
    queryClient.invalidateQueries({ queryKey: ['eval-runs'] });
  };

  const boundLabel = (() => {
    if (!currentDataset) return '';
    if (modeOf(currentDataset.mode) === 2) {
      const ids = currentDataset.knowledge_ids ?? [];
      const names = ids
        .map(
          (id) =>
            knowledgeQuery.data?.find(
              (item) => String(item.knowledge_id) === String(id),
            )?.name,
        )
        .filter(Boolean);
      return names.length > 0 ? `知识库 ${names.join(' / ')}` : '未选择知识库';
    }
    const bot = bots.find((item) => item.agent_id === currentDataset.agent_id);
    return `智能体 ${bot?.name ?? currentDataset.agent_id}`;
  })();

  const caseCount = currentDataset?.case_count ?? 0;

  return (
    <div style={{ padding: 20 }}>
      <PageHeader
        title="评测"
        subtitle="数据集分对话 / 检索两类；实验是主视图，勾选两个终态实验即可对比"
        extra={
          <>
            <Select
              size="small"
              style={{ width: 200 }}
              placeholder="选择智能体"
              value={effectiveAgentId || undefined}
              onChange={(value) => {
                setAgentId(value);
                setDatasetId('');
              }}
              options={bots.map((bot) => ({
                value: bot.agent_id,
                label: bot.name || bot.agent_id,
              }))}
            />
            <Button size="small" icon={<ReloadOutlined />} onClick={refreshAll}>
              刷新
            </Button>
          </>
        }
      />

      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        {/* 左：数据集（按类型分组） */}
        <div style={{ width: 264, flexShrink: 0 }}>
          <DatasetList
            datasets={datasets}
            activeId={datasetId}
            hasAgent={!!spaceId && !!effectiveAgentId}
            loading={datasetsQuery.isLoading}
            saving={saveDatasetMutation.isPending}
            knowledgeOptions={(knowledgeQuery.data ?? []).map((item) => ({
              value: String(item.knowledge_id),
              label: item.name,
            }))}
            workflows={(workflowsQuery.data?.items ?? []).map((w) => ({
              id: w.id,
              name: w.latest_version
                ? `${w.name}（${w.latest_version}）`
                : `${w.name}（未发布）`,
            }))}
            onSelect={setDatasetId}
            onCreate={(values) =>
              saveDatasetMutation.mutateAsync({ values, editing: null })
            }
            onUpdate={(dataset, values) =>
              saveDatasetMutation.mutateAsync({ values, editing: dataset })
            }
            onDelete={(dataset) => deleteDatasetMutation.mutate(dataset.id)}
          />
        </div>

        {/* 右：当前数据集 */}
        <div style={{ flex: 1, minWidth: 0 }}>
          {!currentDataset ? (
            <EmptyState
              description={
                datasets.length === 0
                  ? '先创建一个数据集：对话评测绑智能体，检索评测绑知识库'
                  : '从左侧选一个数据集'
              }
            />
          ) : (
            <>
              {/* 数据集上下文卡：身份 + 最新指标 */}
              <div className="panel-card eval-context">
                <div className="eval-context-head">
                  <span className="eval-context-name">
                    {currentDataset.name}
                  </span>
                  <StatusTag tone={MODE_META[mode].tone}>
                    {MODE_META[mode].label}
                  </StatusTag>
                  <span className="eval-context-meta">{boundLabel}</span>
                  <span className="eval-context-meta">{caseCount} 个用例</span>
                </div>
                {currentDataset.description && (
                  <div className="eval-context-desc">
                    {currentDataset.description}
                  </div>
                )}
                <DatasetKpi mode={mode} runs={runs} />
              </div>

              <Segmented
                size="small"
                value={tab}
                onChange={(v) => setTab(v as 'experiments' | 'cases')}
                options={[
                  {
                    value: 'experiments',
                    label: `实验${runs.length > 0 ? ` ${runs.length}` : ''}`,
                  },
                  {
                    value: 'cases',
                    label: `用例${caseCount > 0 ? ` ${caseCount}` : ''}`,
                  },
                ]}
                style={{ marginBottom: 12 }}
              />

              {tab === 'experiments' ? (
                <ExperimentsPanel
                  key={currentDataset.id}
                  dataset={currentDataset}
                  onOpenCase={openCase}
                />
              ) : (
                <CasePanel
                  key={`${currentDataset.id}-cases`}
                  datasetId={currentDataset.id}
                  mode={mode}
                  target={currentDataset.target_type}
                />
              )}
            </>
          )}
        </div>
      </div>

      <CaseDetailDrawer
        mode={mode}
        result={detail?.result ?? null}
        sideLabel={detail?.sideLabel}
        onClose={() => setDetail(null)}
      />
    </div>
  );
}
