import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Checkbox, Empty, Select, message } from 'antd';
import { PlayCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import { evalRunApi } from '@/service/eval';
import type { EvalRun, EvalRunStatus } from '@/service/eval';
import { modelApi } from '@/service/model';
import { StatusTag } from '@/components/StatusTag';
import type { StatusTone } from '@/service/types';
import { formatTime } from '@/utils/format';
import { CompareDrawer } from './CompareDrawer';
import { ReportDrawer } from './ReportDrawer';
import { RUN_STATUS, fmtPercent } from './shared';

interface Props {
  datasetId: string;
  agentId: string;
}

/**
 * 运行记录 Tab：选版本 → 开始评测 → run 列表（整行点开报告）。
 * 报告本体在 ReportDrawer；这里只负责发起与列表。
 */
export function EvalRunPanel({ datasetId, agentId }: Props) {
  const queryClient = useQueryClient();
  const [versionId, setVersionId] = useState('');
  const [judgeModelId, setJudgeModelId] = useState('');
  const [detailRunId, setDetailRunId] = useState('');
  /** 勾选用于对比的 run（最多两个；按 created_at 自动定 base/target，不让用户选反） */
  const [selected, setSelected] = useState<string[]>([]);
  const [comparePair, setComparePair] = useState<{
    base: string;
    target: string;
  } | null>(null);

  const versionsQuery = useQuery({
    queryKey: ['eval-versions', agentId],
    queryFn: () => evalRunApi.listVersions(agentId),
    enabled: !!agentId,
  });
  const versions = versionsQuery.data ?? [];

  /** judge 模型候选：仅启用的 LLM。llm_judge 判分器缺省用它（run 级），规则判分器用不到 */
  const modelsQuery = useQuery({
    queryKey: ['eval-judge-models'],
    queryFn: modelApi.list,
  });
  const judgeModelOptions = (modelsQuery.data ?? [])
    .filter((m) => m.type === 0 && m.status === 1)
    .sort((a, b) => a.display_name.localeCompare(b.display_name, 'zh'));

  const runsQuery = useQuery({
    queryKey: ['eval-runs', datasetId],
    queryFn: () => evalRunApi.listRuns(datasetId),
    enabled: !!datasetId,
    refetchInterval: 5000,
  });
  const runs = runsQuery.data ?? [];

  /** 勾选/取消勾选一个 run；已选两个时再点只提示，不静默替换 */
  const toggleSelect = (runId: string) => {
    setSelected((prev) => {
      if (prev.includes(runId)) return prev.filter((id) => id !== runId);
      if (prev.length >= 2) {
        message.info('最多选两个 run 对比');
        return prev;
      }
      return [...prev, runId];
    });
  };

  /**
   * 打开对比：base 取 created_at 较小的一次、target 取较大的一次。
   * 定序在数据侧做，用户勾选顺序不影响语义（避免把新版本当基线）。
   */
  const openCompare = () => {
    const picked = runs.filter((run) => selected.includes(run.id));
    if (picked.length !== 2) return;
    const [first, second] = [...picked].sort(
      (a, b) => a.created_at - b.created_at,
    );
    setComparePair({ base: first.id, target: second.id });
  };

  const startMutation = useMutation({
    mutationFn: () =>
      evalRunApi.createRun({
        dataset_id: datasetId,
        version_id: versionId,
        judge_model_id: judgeModelId || undefined,
      }),
    onSuccess: (run) => {
      queryClient.invalidateQueries({ queryKey: ['eval-runs', datasetId] });
      setDetailRunId(run.id);
      message.success('评测已启动');
    },
    onError: (e: Error) => message.error(e.message),
  });

  const runMeta = (status: EvalRunStatus) => RUN_STATUS[status];

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 12,
        }}
      >
        <Select
          size="small"
          style={{ width: 260 }}
          placeholder="选择版本（已发布）"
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
        <Select
          size="small"
          style={{ width: 230 }}
          placeholder="judge 模型（llm_judge 用例需要）"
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
        <Button
          size="small"
          type="primary"
          icon={<PlayCircleOutlined />}
          disabled={!versionId}
          loading={startMutation.isPending}
          onClick={() => startMutation.mutate()}
        >
          开始评测
        </Button>
        <div style={{ flex: 1 }} />
        <Button
          size="small"
          disabled={selected.length !== 2}
          onClick={openCompare}
          title="勾选两个 run 后对比：较早的自动作基线"
        >
          对比{selected.length > 0 ? ` ${selected.length}/2` : ''}
        </Button>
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
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={
            <span style={{ fontSize: 12 }}>
              还没有运行记录；评测跑在不可变的已发布版本上，选一个版本后点「开始评测」
            </span>
          }
          style={{ padding: '32px 0' }}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {runs.map((run) => (
            <RunRow
              key={run.id}
              run={run}
              meta={runMeta(run.status)}
              selected={selected.includes(run.id)}
              onToggleSelect={() => toggleSelect(run.id)}
              onOpen={() => setDetailRunId(run.id)}
            />
          ))}
        </div>
      )}

      <ReportDrawer runId={detailRunId} onClose={() => setDetailRunId('')} />

      {comparePair && (
        <CompareDrawer
          baseRunId={comparePair.base}
          targetRunId={comparePair.target}
          onClose={() => setComparePair(null)}
        />
      )}
    </div>
  );
}

function RunRow({
  run,
  meta,
  selected,
  onToggleSelect,
  onOpen,
}: {
  run: EvalRun;
  meta: { label: string; tone: StatusTone };
  /** 是否被勾选用于对比（最多两个） */
  selected: boolean;
  onToggleSelect: () => void;
  onOpen: () => void;
}) {
  const done = run.case_total ?? 0;
  const passed = run.case_passed ?? 0;
  /** 迷你进度条只在终态展示：跑测中的进度以 status 标签表达，不做假动画 */
  const showBar = run.status === 3;
  /** 只有终态（完成/失败/取消）才允许加入对比：跑测中的结果还在增长，比出来是半截数 */
  const selectable = run.status === 3 || run.status === 4 || run.status === 5;

  return (
    <div className="run-row" onClick={onOpen}>
      <Checkbox
        checked={selected}
        disabled={!selectable}
        onChange={onToggleSelect}
        onClick={(e) => e.stopPropagation()}
        title={
          selectable
            ? '勾选两个 run 可对比'
            : '跑测中的结果还在增长，跑完再对比'
        }
        aria-label="选择本次运行用于对比"
      />
      <span style={{ fontSize: 13, fontWeight: 500, flexShrink: 0 }}>
        {run.version}
      </span>
      <StatusTag tone={meta.tone} dot>
        {meta.label}
      </StatusTag>
      {showBar ? (
        <span
          className="mini-track"
          title={`pass rate ${fmtPercent(run.pass_rate)}`}
        >
          <span
            className="mini-fill"
            style={{
              display: 'block',
              width: `${Math.round((run.pass_rate ?? 0) * 100)}%`,
            }}
          />
        </span>
      ) : (
        <span
          style={{ width: 120, fontSize: 12, color: 'var(--mc-text-tertiary)' }}
        >
          —
        </span>
      )}
      <span
        style={{
          fontSize: 12,
          color: 'var(--mc-text-secondary)',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        通过 {passed}/{done} · pass rate {fmtPercent(run.pass_rate)} · 均分{' '}
        {/* != null 同时挡住 undefined 与后端可能下发的 JSON null */}
        {run.avg_score != null ? run.avg_score.toFixed(1) : '—'}
      </span>
      <div style={{ flex: 1 }} />
      {run.failed_reason && (
        <span
          style={{
            fontSize: 12,
            color: 'var(--mc-error)',
            maxWidth: 260,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={run.failed_reason}
        >
          {run.failed_reason}
        </span>
      )}
      <span
        style={{
          fontSize: 12,
          color: 'var(--mc-text-tertiary)',
          flexShrink: 0,
        }}
      >
        {formatTime(run.created_at)}
      </span>
      <Button
        size="small"
        onClick={onOpen}
        onMouseDown={(e) => e.stopPropagation()}
      >
        报告
      </Button>
    </div>
  );
}
