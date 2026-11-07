import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Drawer,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Switch,
  Table,
  Tag,
  message,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DeleteOutlined,
  EditOutlined,
  ImportOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { botApi } from '@/service/bot';
import { evalApi } from '@/service/eval';
import type { EvalCase, EvalDataset, EvalScorer, EvalScorerType } from '@/service/eval';
import { useSpaceStore } from '@/stores/space';
import { EvalRunPanel } from './RunPanel';

const BORDER = '1px solid var(--mc-border)';

const SCORER_META: Record<EvalScorerType, { label: string; tone: string }> = {
  keyword: { label: '关键词', tone: 'blue' },
  regex: { label: '正则', tone: 'geekblue' },
  json_schema: { label: 'JSON Schema', tone: 'purple' },
  llm_judge: { label: 'LLM 判分', tone: 'gold' },
};

const SCORER_OPTIONS = (Object.keys(SCORER_META) as EvalScorerType[]).map((type) => ({
  value: type,
  label: SCORER_META[type].label,
}));

interface ScorerFormValue {
  type: EvalScorerType;
  all?: string[];
  min_ratio?: number;
  pattern?: string;
  schema?: string;
  model_id?: string;
  threshold?: number;
  rubric?: string;
}

interface CaseFormValues {
  input: string;
  keywords?: string[];
  must_not?: string[];
  points?: string[];
  scorers?: ScorerFormValue[];
}

function emptyCaseValues(): CaseFormValues {
  return { input: '', keywords: [], must_not: [], points: [], scorers: [] };
}

/** 表单值 -> 接口 payload（空数组不传，避免落库空壳） */
function toScorers(list?: ScorerFormValue[]): EvalScorer[] {
  return (list ?? [])
    .filter((item) => item && item.type)
    .map((item) => {
      const scorer: EvalScorer = { type: item.type };
      if (item.type === 'keyword') {
        if (item.all && item.all.length > 0) scorer.all = item.all;
        if (item.min_ratio !== undefined && item.min_ratio !== null) {
          scorer.min_ratio = item.min_ratio;
        }
      }
      if (item.type === 'regex' && item.pattern) scorer.pattern = item.pattern;
      if (item.type === 'json_schema' && item.schema) scorer.schema = item.schema;
      if (item.type === 'llm_judge') {
        if (item.rubric) scorer.rubric = item.rubric;
        if (item.threshold !== undefined && item.threshold !== null) {
          scorer.threshold = item.threshold;
        }
        if (item.model_id) scorer.model_id = item.model_id;
      }
      return scorer;
    });
}

function scorerSummary(scorer: EvalScorer): string {
  switch (scorer.type) {
    case 'keyword':
      return scorer.all?.length ? `命中：${scorer.all.join(' / ')}` : `命中率 ≥ ${scorer.min_ratio ?? 0}`;
    case 'regex':
      return scorer.pattern ?? '';
    case 'json_schema':
      return 'JSON Schema';
    case 'llm_judge':
      return `阈值 ${scorer.threshold ?? 0} · ${scorer.rubric ?? ''}`;
    default:
      return '';
  }
}

export default function EvalPage() {
  const space = useSpaceStore((s) => s.currentSpace);
  const spaceId = space?.space_id ? String(space.space_id) : '';
  const queryClient = useQueryClient();

  const [agentId, setAgentId] = useState('');
  const [datasetId, setDatasetId] = useState('');
  const [datasetModal, setDatasetModal] = useState<{ open: boolean; editing: EvalDataset | null }>({
    open: false,
    editing: null,
  });
  const [caseDrawer, setCaseDrawer] = useState<{ open: boolean; editing: EvalCase | null }>({
    open: false,
    editing: null,
  });
  const [importModal, setImportModal] = useState(false);
  const [datasetForm] = Form.useForm<{ name: string; description?: string }>();
  const [caseForm] = Form.useForm<CaseFormValues>();
  const [importForm] = Form.useForm<{ message_id: string }>();
  const watchedScorers = Form.useWatch('scorers', caseForm) as ScorerFormValue[] | undefined;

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
  const datasets = datasetsQuery.data ?? [];

  const currentDataset = useMemo(
    () => datasets.find((item) => item.id === datasetId) ?? null,
    [datasets, datasetId],
  );

  const casesQuery = useQuery({
    queryKey: ['eval-cases', datasetId],
    queryFn: () => evalApi.listCases(datasetId),
    enabled: !!datasetId,
  });
  const cases = casesQuery.data ?? [];

  const invalidateDatasets = () =>
    queryClient.invalidateQueries({ queryKey: ['eval-datasets'] });
  const invalidateCases = () => queryClient.invalidateQueries({ queryKey: ['eval-cases'] });

  const saveDatasetMutation = useMutation({
    mutationFn: (values: { name: string; description?: string }) =>
      datasetModal.editing
        ? evalApi.updateDataset({
            dataset_id: datasetModal.editing.id,
            name: values.name,
            description: values.description,
          })
        : evalApi.createDataset({
            space_id: spaceId,
            agent_id: effectiveAgentId,
            name: values.name,
            description: values.description,
          }),
    onSuccess: (data) => {
      invalidateDatasets();
      setDatasetModal({ open: false, editing: null });
      if (data?.id) setDatasetId(data.id);
      message.success(datasetModal.editing ? '数据集已保存' : '数据集已创建');
    },
    onError: (e: Error) => message.error(e.message),
  });

  const deleteDatasetMutation = useMutation({
    mutationFn: (id: string) => evalApi.deleteDataset(id),
    onSuccess: () => {
      invalidateDatasets();
      setDatasetId('');
      message.success('数据集已删除');
    },
    onError: (e: Error) => message.error(e.message),
  });

  const saveCaseMutation = useMutation({
    mutationFn: (values: CaseFormValues) => {
      const expected = {
        keywords: values.keywords ?? [],
        must_not: values.must_not ?? [],
        points: values.points ?? [],
      };
      const scorers = toScorers(values.scorers);
      if (caseDrawer.editing) {
        return evalApi.updateCase({
          case_id: caseDrawer.editing.id,
          input: values.input,
          expected,
          scorers,
        });
      }
      return evalApi.createCase({
        dataset_id: datasetId,
        input: values.input,
        expected,
        scorers,
      });
    },
    onSuccess: () => {
      invalidateCases();
      invalidateDatasets();
      setCaseDrawer({ open: false, editing: null });
      message.success(caseDrawer.editing ? '用例已保存' : '用例已添加');
    },
    onError: (e: Error) => message.error(e.message),
  });

  const toggleCaseMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      evalApi.updateCase({ case_id: id, enabled }),
    onSuccess: invalidateCases,
    onError: (e: Error) => message.error(e.message),
  });

  const deleteCaseMutation = useMutation({
    mutationFn: (id: string) => evalApi.deleteCase(id),
    onSuccess: () => {
      invalidateCases();
      invalidateDatasets();
      message.success('用例已删除');
    },
    onError: (e: Error) => message.error(e.message),
  });

  const importCaseMutation = useMutation({
    mutationFn: (messageId: string) => evalApi.caseFromMessage(messageId, datasetId),
    onSuccess: () => {
      invalidateCases();
      invalidateDatasets();
      setImportModal(false);
      importForm.resetFields();
      message.success('已按该消息生成用例草稿');
    },
    onError: (e: Error) => message.error(e.message),
  });

  const openCreateDataset = () => {
    setDatasetModal({ open: true, editing: null });
    datasetForm.setFieldsValue({ name: '', description: '' });
  };

  const openEditDataset = (dataset: EvalDataset) => {
    setDatasetModal({ open: true, editing: dataset });
    datasetForm.setFieldsValue({ name: dataset.name, description: dataset.description });
  };

  const openCreateCase = () => {
    setCaseDrawer({ open: true, editing: null });
    caseForm.setFieldsValue(emptyCaseValues());
  };

  const openEditCase = (item: EvalCase) => {
    setCaseDrawer({ open: true, editing: item });
    caseForm.setFieldsValue({
      input: item.input,
      keywords: item.expected?.keywords ?? [],
      must_not: item.expected?.must_not ?? [],
      points: item.expected?.points ?? [],
      scorers: (item.scorers ?? []).map((scorer) => ({ ...scorer })),
    });
  };

  const caseColumns: ColumnsType<EvalCase> = [
    {
      title: '输入',
      dataIndex: 'input',
      key: 'input',
      render: (value: string) => (
        <span style={{ fontSize: 13 }} title={value}>
          {value}
        </span>
      ),
    },
    {
      title: '判分器',
      dataIndex: 'scorers',
      key: 'scorers',
      width: 300,
      render: (scorers?: EvalScorer[]) =>
        !scorers || scorers.length === 0 ? (
          <span style={{ color: 'var(--mc-text-tertiary)' }}>未配置</span>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {scorers.map((scorer, index) => (
              <span key={`${scorer.type}-${index}`} style={{ fontSize: 12 }}>
                <Tag color={SCORER_META[scorer.type]?.tone} style={{ marginInlineEnd: 6 }}>
                  {SCORER_META[scorer.type]?.label ?? scorer.type}
                </Tag>
                <span style={{ color: 'var(--mc-text-secondary)' }}>{scorerSummary(scorer)}</span>
              </span>
            ))}
          </div>
        ),
    },
    {
      title: '来源',
      dataIndex: 'source',
      key: 'source',
      width: 100,
      render: (source?: number) =>
        source === 2 ? <Tag>点踩</Tag> : <span style={{ color: 'var(--mc-text-tertiary)' }}>手写</span>,
    },
    {
      title: '启用',
      dataIndex: 'enabled',
      key: 'enabled',
      width: 80,
      render: (enabled: boolean | undefined, record) => (
        <Switch
          size="small"
          checked={enabled !== false}
          onChange={(checked) => toggleCaseMutation.mutate({ id: record.id, enabled: checked })}
        />
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 120,
      render: (_, record) => (
        <div style={{ display: 'flex', gap: 4 }}>
          <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openEditCase(record)} />
          <Button
            type="text"
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() =>
              Modal.confirm({
                title: '删除这个用例？',
                content: '软删，可重新创建；不会影响已跑过的评测结果。',
                okText: '删除',
                okButtonProps: { danger: true },
                cancelText: '取消',
                onOk: () => deleteCaseMutation.mutate(record.id),
              })
            }
          />
        </div>
      ),
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <PageHeader
        title="评测"
        subtitle="用例跑在不可变的 agent 版本上；M1 先做数据集与用例管理"
        extra={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Select
              size="small"
              style={{ width: 200 }}
              placeholder="选择智能体"
              value={effectiveAgentId || undefined}
              onChange={(value) => {
                setAgentId(value);
                setDatasetId('');
              }}
              options={bots.map((bot) => ({ value: bot.agent_id, label: bot.name || bot.agent_id }))}
            />
            <Button size="small" icon={<ReloadOutlined />} onClick={() => datasetsQuery.refetch()}>
              刷新
            </Button>
            <Button size="small" type="primary" icon={<PlusOutlined />} onClick={openCreateDataset}>
              新建数据集
            </Button>
          </div>
        }
      />

      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        {/* 左：数据集列表 */}
        <div style={{ width: 260, flexShrink: 0 }}>
          {!spaceId || !effectiveAgentId ? (
            <EmptyState description="先选择空间与智能体" padding={40} />
          ) : datasets.length === 0 ? (
            <EmptyState description="还没有数据集" padding={40}>
              <Button size="small" type="primary" onClick={openCreateDataset}>
                新建数据集
              </Button>
            </EmptyState>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {datasets.map((dataset) => {
                const active = dataset.id === datasetId;
                return (
                  <div
                    key={dataset.id}
                    onClick={() => setDatasetId(dataset.id)}
                    style={{
                      border: active ? '1px solid var(--mc-primary)' : BORDER,
                      borderRadius: 4,
                      padding: '10px 12px',
                      cursor: 'pointer',
                      background: active ? 'var(--mc-fill-quaternary)' : 'transparent',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 13, fontWeight: 500, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {dataset.name}
                      </span>
                      <Button
                        type="text"
                        size="small"
                        icon={<EditOutlined style={{ fontSize: 12 }} />}
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditDataset(dataset);
                        }}
                      />
                      <Button
                        type="text"
                        size="small"
                        danger
                        icon={<DeleteOutlined style={{ fontSize: 12 }} />}
                        onClick={(e) => {
                          e.stopPropagation();
                          Modal.confirm({
                            title: `删除数据集「${dataset.name}」？`,
                            content: '会连同其下用例一起软删。',
                            okText: '删除',
                            okButtonProps: { danger: true },
                            cancelText: '取消',
                            onOk: () => deleteDatasetMutation.mutate(dataset.id),
                          });
                        }}
                      />
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--mc-text-tertiary)', marginTop: 2 }}>
                      {(dataset.case_count ?? 0) > 0 ? `${dataset.case_count} 个用例` : '还没有用例'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 右：用例 */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 500 }}>
              {currentDataset ? currentDataset.name : '用例'}
            </div>
            <div style={{ flex: 1 }} />
            <Button
              size="small"
              icon={<ImportOutlined />}
              disabled={!datasetId}
              onClick={() => setImportModal(true)}
            >
              从消息转用例
            </Button>
            <Button size="small" type="primary" icon={<PlusOutlined />} disabled={!datasetId} onClick={openCreateCase}>
              新建用例
            </Button>
          </div>

          {!datasetId ? (
            <EmptyState description="从左侧选一个数据集" />
          ) : casesQuery.isLoading ? (
            <EmptyState description="加载中…" />
          ) : cases.length === 0 ? (
            <EmptyState description="还没有用例">
              <Button size="small" type="primary" onClick={openCreateCase}>
                新建用例
              </Button>
            </EmptyState>
          ) : (
            <Table
              size="small"
              rowKey="id"
              columns={caseColumns}
              dataSource={cases}
              pagination={false}
            />
          )}
        </div>
      </div>

      {/* 评测运行：选版本 → 跑 → 报告（逐 case 可下钻 trace） */}
      {datasetId && <EvalRunPanel key={datasetId} datasetId={datasetId} agentId={effectiveAgentId} />}

      {/* 数据集 新建/编辑 */}
      <Modal
        title={datasetModal.editing ? '编辑数据集' : '新建数据集'}
        open={datasetModal.open}
        onCancel={() => setDatasetModal({ open: false, editing: null })}
        footer={null}
        width={480}
        destroyOnHidden
      >
        <Form form={datasetForm} layout="vertical" onFinish={(values) => saveDatasetMutation.mutate(values)}>
          <Form.Item
            name="name"
            label="数据集名称"
            rules={[{ required: true, message: '请填写数据集名称' }]}
          >
            <Input placeholder="如 退货问答回归集" maxLength={64} />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} placeholder="这组用例覆盖什么场景" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={saveDatasetMutation.isPending}>
            {datasetModal.editing ? '保存' : '创建'}
          </Button>
        </Form>
      </Modal>

      {/* 用例 新建/编辑 */}
      <Drawer
        title={caseDrawer.editing ? '编辑用例' : '新建用例'}
        open={caseDrawer.open}
        width={620}
        onClose={() => setCaseDrawer({ open: false, editing: null })}
        destroyOnHidden
        extra={
          <Button
            type="primary"
            size="small"
            loading={saveCaseMutation.isPending}
            onClick={() => caseForm.submit()}
          >
            保存
          </Button>
        }
      >
        <Form form={caseForm} layout="vertical" onFinish={(values) => saveCaseMutation.mutate(values)}>
          <Form.Item
            name="input"
            label="用户输入"
            rules={[{ required: true, message: '请填写用户输入' }]}
          >
            <Input.TextArea rows={3} placeholder="发给智能体的问题" />
          </Form.Item>

          <div style={{ fontSize: 13, fontWeight: 500, margin: '4px 0 8px' }}>期望（给人看）</div>
          <Form.Item name="keywords" label="必须出现的关键词">
            <Select mode="tags" placeholder="回车添加，如 7 天" open={false} suffixIcon={null} />
          </Form.Item>
          <Form.Item name="must_not" label="禁止出现">
            <Select mode="tags" placeholder="回车添加" open={false} suffixIcon={null} />
          </Form.Item>
          <Form.Item name="points" label="要点清单">
            <Select mode="tags" placeholder="回车添加，如 说明运费由谁承担" open={false} suffixIcon={null} />
          </Form.Item>

          <div style={{ fontSize: 13, fontWeight: 500, margin: '12px 0 8px' }}>判分器（给机器用）</div>
          <Form.List name="scorers">
            {(fields, { add, remove }) => (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {fields.map((field) => {
                  const type = watchedScorers?.[field.name]?.type;
                  return (
                    <div key={field.key} style={{ border: BORDER, borderRadius: 4, padding: 12 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                        <Form.Item
                          name={[field.name, 'type']}
                          rules={[{ required: true, message: '选择判分器类型' }]}
                          style={{ width: 160, marginBottom: 8 }}
                        >
                          <Select placeholder="类型" options={SCORER_OPTIONS} />
                        </Form.Item>
                        <div style={{ flex: 1 }} />
                        <Button
                          type="text"
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          onClick={() => remove(field.name)}
                        />
                      </div>

                      {type === 'keyword' && (
                        <>
                          <Form.Item name={[field.name, 'all']} label="必须全部命中" style={{ marginBottom: 8 }}>
                            <Select mode="tags" placeholder="回车添加关键词" open={false} suffixIcon={null} />
                          </Form.Item>
                          <Form.Item
                            name={[field.name, 'min_ratio']}
                            label="或：命中比例下限"
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber min={0.1} max={1} step={0.1} placeholder="0.8" style={{ width: 160 }} />
                          </Form.Item>
                        </>
                      )}

                      {type === 'regex' && (
                        <Form.Item name={[field.name, 'pattern']} label="正则" style={{ marginBottom: 0 }}>
                          <Input placeholder="7\s*天" />
                        </Form.Item>
                      )}

                      {type === 'json_schema' && (
                        <Form.Item name={[field.name, 'schema']} label="JSON Schema" style={{ marginBottom: 0 }}>
                          <Input.TextArea rows={4} placeholder='{"type":"object","required":["order_id"]}' />
                        </Form.Item>
                      )}

                      {type === 'llm_judge' && (
                        <>
                          <Form.Item name={[field.name, 'rubric']} label="评分标准" style={{ marginBottom: 8 }}>
                            <Input.TextArea
                              rows={3}
                              placeholder="回答必须给出退货时限与运费承担方，缺一扣 50 分"
                            />
                          </Form.Item>
                          <div style={{ display: 'flex', gap: 12 }}>
                            <Form.Item name={[field.name, 'threshold']} label="通过阈值" style={{ marginBottom: 0 }}>
                              <InputNumber min={0} max={100} placeholder="70" style={{ width: 120 }} />
                            </Form.Item>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
                <Button size="small" icon={<PlusOutlined />} onClick={() => add({ type: 'keyword' })}>
                  添加判分器
                </Button>
              </div>
            )}
          </Form.List>
        </Form>
      </Drawer>

      {/* 从消息转用例 */}
      <Modal
        title="从消息转用例"
        open={importModal}
        onCancel={() => setImportModal(false)}
        footer={null}
        width={440}
        destroyOnHidden
      >
        <Form
          form={importForm}
          layout="vertical"
          onFinish={(values) => importCaseMutation.mutate(values.message_id.trim())}
        >
          <Form.Item
            name="message_id"
            label="消息 ID"
            extra="填被点踩的那条助手消息；会用同轮的提问生成用例草稿"
            rules={[{ required: true, message: '请填写消息 ID' }]}
          >
            <Input placeholder="如 217" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={importCaseMutation.isPending}>
            生成用例
          </Button>
        </Form>
      </Modal>
    </div>
  );
}
