import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Select, Tabs, message } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { botApi } from '@/service/bot';
import { evalApi, evalRunApi } from '@/service/eval';
import type { EvalDataset } from '@/service/eval';
import { useSpaceStore } from '@/stores/space';
import { CasePanel } from './CasePanel';
import { DatasetList } from './DatasetList';
import type { DatasetFormValues } from './DatasetList';
import { EvalRunPanel } from './RunPanel';

/**
 * 评测页：左列数据集，右侧 Tabs（用例 / 运行记录）。
 * 旧版三块纵向硬堆、报告藏在 860px 抽屉里；重排后运行与用例同层，
 * 报告抽屉加宽到 960 并补了 pass rate 环与状态分布。
 */
export default function EvalPage() {
  const space = useSpaceStore((s) => s.currentSpace);
  const spaceId = space?.space_id ? String(space.space_id) : '';
  const queryClient = useQueryClient();

  const [agentId, setAgentId] = useState('');
  const [datasetId, setDatasetId] = useState('');
  const [tab, setTab] = useState('cases');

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

  // 运行记录 Tab 的数量徽标：与 RunPanel 共用同一个 queryKey，缓存自动共享
  const runsQuery = useQuery({
    queryKey: ['eval-runs', datasetId],
    queryFn: () => evalRunApi.listRuns(datasetId),
    enabled: !!datasetId,
  });
  const runsCount = runsQuery.data?.length ?? 0;

  const currentDataset = useMemo(
    () => datasets.find((item) => item.id === datasetId) ?? null,
    [datasets, datasetId],
  );

  const saveDatasetMutation = useMutation({
    mutationFn: ({
      values,
      editing,
    }: {
      values: DatasetFormValues;
      editing: EvalDataset | null;
    }) =>
      editing
        ? evalApi.updateDataset({
            dataset_id: editing.id,
            name: values.name,
            description: values.description,
          })
        : evalApi.createDataset({
            space_id: spaceId,
            agent_id: effectiveAgentId,
            name: values.name,
            description: values.description,
          }),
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

  const tabItems = [
    {
      key: 'cases',
      label: '用例',
      children: <CasePanel key={datasetId} datasetId={datasetId} />,
    },
    {
      key: 'runs',
      label: `运行记录${runsCount > 0 ? ` · ${runsCount}` : ''}`,
      children: (
        <EvalRunPanel
          key={datasetId}
          datasetId={datasetId}
          agentId={effectiveAgentId}
        />
      ),
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <PageHeader
        title="评测"
        subtitle="用例跑在不可变的 agent 版本上；改 prompt 前先跑一遍，过了再发布"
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
        {/* 左：数据集列表（新建/编辑/删除都收在 DatasetList 里） */}
        <div style={{ width: 264, flexShrink: 0 }}>
          <DatasetList
            datasets={datasets}
            activeId={datasetId}
            hasAgent={!!spaceId && !!effectiveAgentId}
            loading={datasetsQuery.isLoading}
            saving={saveDatasetMutation.isPending}
            onSelect={setDatasetId}
            onCreate={(values) =>
              saveDatasetMutation.mutate({ values, editing: null })
            }
            onUpdate={(dataset, values) =>
              saveDatasetMutation.mutate({ values, editing: dataset })
            }
            onDelete={(dataset) => deleteDatasetMutation.mutate(dataset.id)}
          />
        </div>

        {/* 右：当前数据集的用例与运行 */}
        <div style={{ flex: 1, minWidth: 0 }}>
          {!datasetId ? (
            <EmptyState
              description={
                datasets.length === 0
                  ? '先创建一个数据集，再往里加用例'
                  : '从左侧选一个数据集'
              }
            />
          ) : (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <span style={{ fontSize: 14, fontWeight: 500 }}>
                  {currentDataset?.name ?? '用例'}
                </span>
                {currentDataset?.description && (
                  <span className="text-tertiary" style={{ fontSize: 12 }}>
                    {currentDataset.description}
                  </span>
                )}
              </div>
              <Tabs activeKey={tab} onChange={setTab} items={tabItems} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
