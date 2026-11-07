import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Drawer, Empty, Select, Spin, Table, Tag, message } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { PlayCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import { TrajectorySpans } from '@/pages/bot/ide/trajectory/TrajectorySpans';
import { evalRunApi } from '@/service/eval';
import type { EvalResult, EvalResultStatus, EvalRunStatus } from '@/service/eval';

const BORDER = '1px solid var(--mc-border)';

const RUN_STATUS: Record<EvalRunStatus, { label: string; tone: string }> = {
  1: { label: '排队中', tone: 'default' },
  2: { label: '跑测中', tone: 'processing' },
  3: { label: '已完成', tone: 'success' },
  4: { label: '失败', tone: 'error' },
  5: { label: '已取消', tone: 'warning' },
};

const RESULT_STATUS: Record<EvalResultStatus, { label: string; tone: string }> = {
  1: { label: '通过', tone: 'success' },
  2: { label: '未通过', tone: 'error' },
  3: { label: '出错', tone: 'warning' },
  4: { label: '跳过', tone: 'default' },
};

function fmtPercent(value?: number): string {
  if (value === undefined || value === null) return '—';
  return `${(value * 100).toFixed(1)}%`;
}

function fmtDuration(ms?: number): string {
  if (!ms || ms <= 0) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function statusTag<T extends number>(
  meta: Record<T, { label: string; tone: string }>,
  status: T,
) {
  const item = meta[status];
  return <Tag color={item?.tone}>{item?.label ?? status}</Tag>;
}

interface Props {
  datasetId: string;
  agentId: string;
}

/** 评测运行区：选版本 → 跑 → 报告（逐 case 可下钻到阶段 7 的 trace_span） */
export function EvalRunPanel({ datasetId, agentId }: Props) {
  const queryClient = useQueryClient();
  const [versionId, setVersionId] = useState('');
  const [detailRunId, setDetailRunId] = useState('');

  const versionsQuery = useQuery({
    queryKey: ['eval-versions', agentId],
    queryFn: () => evalRunApi.listVersions(agentId),
    enabled: !!agentId,
  });
  const versions = versionsQuery.data ?? [];

  const runsQuery = useQuery({
    queryKey: ['eval-runs', datasetId],
    queryFn: () => evalRunApi.listRuns(datasetId),
    enabled: !!datasetId,
    refetchInterval: 5000,
  });
  const runs = runsQuery.data ?? [];

  const detailQuery = useQuery({
    queryKey: ['eval-run-detail', detailRunId],
    queryFn: () => evalRunApi.getRun(detailRunId),
    enabled: !!detailRunId,
    // 跑测中轮询，跑完自动停
    refetchInterval: (query) => {
      const status = query.state.data?.run.status;
      return status === 1 || status === 2 ? 2000 : false;
    },
  });
  const detail = detailQuery.data;


  const startMutation = useMutation({
    mutationFn: () => evalRunApi.createRun({ dataset_id: datasetId, version_id: versionId }),
    onSuccess: (run) => {
      queryClient.invalidateQueries({ queryKey: ['eval-runs', datasetId] });
      setDetailRunId(run.id);
      message.success('评测已启动');
    },
    onError: (e: Error) => message.error(e.message),
  });

  const cancelMutation = useMutation({
    mutationFn: (runId: string) => evalRunApi.cancelRun(runId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['eval-runs', datasetId] });
      queryClient.invalidateQueries({ queryKey: ['eval-run-detail', detailRunId] });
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
        <span style={{ fontSize: 13 }}>{value || `用例 #${record.case_id}`}</span>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: EvalResultStatus) => statusTag(RESULT_STATUS, status),
    },
    {
      title: '分数',
      dataIndex: 'score',
      key: 'score',
      width: 80,
      align: 'right',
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
      render: (reason?: string) =>
        reason ? (
          <span style={{ fontSize: 12, color: 'var(--mc-text-secondary)' }}>{reason}</span>
        ) : (
          <span style={{ color: 'var(--mc-text-tertiary)' }}>—</span>
        ),
    },
  ];

  return (
    <div style={{ marginTop: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <div style={{ fontSize: 14, fontWeight: 500 }}>评测运行</div>
        <div style={{ flex: 1 }} />
        <Select
          size="small"
          style={{ width: 220 }}
          placeholder="选择版本（已发布）"
          value={versionId || undefined}
          loading={versionsQuery.isLoading}
          onChange={setVersionId}
          options={versions.map((item) => ({
            value: item.version_id,
            label: `${item.version}${item.name ? ` · ${item.name}` : ''}${item.online ? '（线上）' : ''}`,
          }))}
          notFoundContent={<span style={{ fontSize: 12 }}>该智能体还没有已发布版本</span>}
        />
        <Button
          size="small"
          icon={<ReloadOutlined />}
          onClick={() => runsQuery.refetch()}
          loading={runsQuery.isFetching}
        >
          刷新
        </Button>
        <Button
          size="small"
          type="primary"
          icon={<PlayCircleOutlined />}
          disabled={!datasetId || !versionId}
          loading={startMutation.isPending}
          onClick={() => startMutation.mutate()}
        >
          开始评测
        </Button>
      </div>

      {runs.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={<span style={{ fontSize: 12 }}>还没有运行记录；选一个版本后点「开始评测」</span>}
          style={{ padding: '24px 0' }}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {runs.map((run) => (
            <div
              key={run.id}
              style={{
                border: BORDER,
                borderRadius: 4,
                padding: '10px 12px',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 500 }}>{run.version}</span>
              {statusTag(RUN_STATUS, run.status)}
              <span style={{ fontSize: 12, color: 'var(--mc-text-secondary)' }}>
                通过 {(run.case_passed ?? 0)}/{(run.case_total ?? 0)} · pass rate{' '}
                {fmtPercent(run.pass_rate)} · 均分 {run.avg_score !== undefined ? run.avg_score.toFixed(1) : '—'}
              </span>
              <div style={{ flex: 1 }} />
              {run.failed_reason && (
                <span style={{ fontSize: 12, color: 'var(--mc-error)' }}>{run.failed_reason}</span>
              )}
              <Button size="small" onClick={() => setDetailRunId(run.id)}>
                报告
              </Button>
            </div>
          ))}
        </div>
      )}

      <Drawer
        title="评测报告"
        open={!!detailRunId}
        width={860}
        onClose={() => setDetailRunId('')}
        destroyOnHidden
      >
        {detailQuery.isLoading || !detail ? (
          <div style={{ padding: 40, textAlign: 'center' }}>
            <Spin />
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
              <Meta label="版本" value={detail.run.version} />
              <Meta label="状态" value={RUN_STATUS[detail.run.status]?.label ?? String(detail.run.status)} />
              <Meta label="Pass rate" value={fmtPercent(detail.run.pass_rate)} />
              <Meta
                label="通过 / 总数"
                value={`${detail.run.case_passed ?? 0} / ${detail.run.case_total ?? 0}`}
              />
              <Meta
                label="均分"
                value={detail.run.avg_score !== undefined ? detail.run.avg_score.toFixed(1) : '—'}
              />
            </div>

            {(detail.run.status === 1 || detail.run.status === 2) && (
              <div style={{ marginBottom: 12 }}>
                <Button size="small" danger onClick={() => cancelMutation.mutate(detail.run.id)}>
                  取消本次评测
                </Button>
              </div>
            )}

            <Table
              size="small"
              rowKey="id"
              columns={resultColumns}
              dataSource={detail.results}
              pagination={false}
              expandable={{
                expandedRowRender: (record) => (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {record.output && (
                      <div>
                        <div style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}>回答</div>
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
                    {record.chat_run_id && <TrajectorySpans runId={record.chat_run_id} />}
                  </div>
                ),
                rowExpandable: (record) => !!record.output || !!record.chat_run_id,
              }}
            />
          </>
        )}
      </Drawer>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ border: BORDER, borderRadius: 4, padding: '8px 12px', minWidth: 120 }}>
      <div style={{ fontSize: 11, color: 'var(--mc-text-tertiary)' }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 600 }}>{value}</div>
    </div>
  );
}
