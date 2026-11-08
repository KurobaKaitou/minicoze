import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Checkbox,
  Drawer,
  Form,
  Input,
  InputNumber,
  Modal,
  Segmented,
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
} from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { StatusTag } from '@/components/StatusTag';
import { evalApi } from '@/service/eval';
import type { EvalCase, EvalScorer, EvalScorerType } from '@/service/eval';

const BORDER = '1px solid var(--mc-border)';

/** 判分器类型是类别标签（不是状态），保留 antd Tag 彩色点缀 */
const SCORER_META: Record<EvalScorerType, { label: string; tone: string }> = {
  keyword: { label: '关键词', tone: 'blue' },
  regex: { label: '正则', tone: 'geekblue' },
  json_schema: { label: 'JSON Schema', tone: 'purple' },
  llm_judge: { label: 'LLM 判分', tone: 'gold' },
};

const SCORER_OPTIONS = (Object.keys(SCORER_META) as EvalScorerType[]).map(
  (type) => ({
    value: type,
    label: SCORER_META[type].label,
  }),
);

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
      if (item.type === 'json_schema' && item.schema)
        scorer.schema = item.schema;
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
      return scorer.all?.length
        ? `命中：${scorer.all.join(' / ')}`
        : `命中率 ≥ ${scorer.min_ratio ?? 0}`;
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

type SourceFilter = 'all' | 'manual' | 'feedback';

interface Props {
  datasetId: string;
}

/**
 * 用例 Tab：筛选 + 用例表 + 新建/编辑 Drawer（含判分器 Form.List）+ 点踩转用例。
 * 数据自洽：只依赖 datasetId；保存后同时失效数据集列表（case_count 会变）。
 */
export function CasePanel({ datasetId }: Props) {
  const queryClient = useQueryClient();
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [enabledOnly, setEnabledOnly] = useState(false);
  const [caseDrawer, setCaseDrawer] = useState<{
    open: boolean;
    editing: EvalCase | null;
  }>({
    open: false,
    editing: null,
  });
  const [importModal, setImportModal] = useState(false);
  const [caseForm] = Form.useForm<CaseFormValues>();
  const [importForm] = Form.useForm<{ message_id: string }>();
  const watchedScorers = Form.useWatch('scorers', caseForm) as
    ScorerFormValue[] | undefined;

  const casesQuery = useQuery({
    queryKey: ['eval-cases', datasetId],
    queryFn: () => evalApi.listCases(datasetId),
    enabled: !!datasetId,
  });
  const cases = useMemo(() => casesQuery.data ?? [], [casesQuery.data]);

  const filteredCases = useMemo(
    () =>
      cases.filter((item) => {
        if (enabledOnly && item.enabled === false) return false;
        if (sourceFilter === 'manual' && item.source === 2) return false;
        if (sourceFilter === 'feedback' && item.source !== 2) return false;
        return true;
      }),
    [cases, sourceFilter, enabledOnly],
  );

  const invalidateCases = () =>
    queryClient.invalidateQueries({ queryKey: ['eval-cases'] });
  const invalidateDatasets = () =>
    queryClient.invalidateQueries({ queryKey: ['eval-datasets'] });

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
    mutationFn: (messageId: string) =>
      evalApi.caseFromMessage(messageId, datasetId),
    onSuccess: () => {
      invalidateCases();
      invalidateDatasets();
      setImportModal(false);
      importForm.resetFields();
      message.success('已按该消息生成用例草稿');
    },
    onError: (e: Error) => message.error(e.message),
  });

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
                <Tag
                  color={SCORER_META[scorer.type]?.tone}
                  style={{ marginInlineEnd: 6 }}
                >
                  {SCORER_META[scorer.type]?.label ?? scorer.type}
                </Tag>
                <span style={{ color: 'var(--mc-text-secondary)' }}>
                  {scorerSummary(scorer)}
                </span>
              </span>
            ))}
          </div>
        ),
    },
    {
      title: '来源',
      dataIndex: 'source',
      key: 'source',
      width: 90,
      render: (source?: number) =>
        source === 2 ? (
          <StatusTag tone="purple">点踩</StatusTag>
        ) : (
          <span style={{ color: 'var(--mc-text-tertiary)' }}>手写</span>
        ),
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
          onChange={(checked) =>
            toggleCaseMutation.mutate({ id: record.id, enabled: checked })
          }
        />
      ),
    },
    {
      title: '操作',
      key: 'action',
      width: 120,
      render: (_, record) => (
        <div style={{ display: 'flex', gap: 4 }}>
          <Button
            type="text"
            size="small"
            icon={<EditOutlined />}
            onClick={() => openEditCase(record)}
          />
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
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 12,
        }}
      >
        <Segmented
          size="small"
          value={sourceFilter}
          onChange={(v) => setSourceFilter(v as SourceFilter)}
          options={[
            { label: '全部', value: 'all' },
            { label: '手写', value: 'manual' },
            { label: '点踩', value: 'feedback' },
          ]}
        />
        <Checkbox
          checked={enabledOnly}
          onChange={(e) => setEnabledOnly(e.target.checked)}
          style={{ fontSize: 12 }}
        >
          只看启用
        </Checkbox>
        <div style={{ flex: 1 }} />
        <Button
          size="small"
          icon={<ImportOutlined />}
          onClick={() => setImportModal(true)}
        >
          从消息转用例
        </Button>
        <Button
          size="small"
          type="primary"
          icon={<PlusOutlined />}
          onClick={openCreateCase}
        >
          新建用例
        </Button>
      </div>

      {casesQuery.isLoading ? (
        <EmptyState description="加载中…" />
      ) : filteredCases.length === 0 ? (
        <EmptyState
          description={
            cases.length === 0 ? (
              <>还没有用例；先手写一条，或在对话里点踩一条消息后到这里转换</>
            ) : (
              '当前筛选条件下没有用例'
            )
          }
        >
          {cases.length === 0 && (
            <Button size="small" type="primary" onClick={openCreateCase}>
              新建用例
            </Button>
          )}
        </EmptyState>
      ) : (
        <Table
          size="small"
          rowKey="id"
          columns={caseColumns}
          dataSource={filteredCases}
          pagination={false}
        />
      )}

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
        <Form
          form={caseForm}
          layout="vertical"
          onFinish={(values) => saveCaseMutation.mutate(values)}
        >
          <Form.Item
            name="input"
            label="用户输入"
            rules={[{ required: true, message: '请填写用户输入' }]}
          >
            <Input.TextArea rows={3} placeholder="发给智能体的问题" />
          </Form.Item>

          <div style={{ fontSize: 13, fontWeight: 500, margin: '4px 0 8px' }}>
            期望（给人看）
          </div>
          <Form.Item name="keywords" label="必须出现的关键词">
            <Select
              mode="tags"
              placeholder="回车添加，如 7 天"
              open={false}
              suffixIcon={null}
            />
          </Form.Item>
          <Form.Item name="must_not" label="禁止出现">
            <Select
              mode="tags"
              placeholder="回车添加"
              open={false}
              suffixIcon={null}
            />
          </Form.Item>
          <Form.Item name="points" label="要点清单">
            <Select
              mode="tags"
              placeholder="回车添加，如 说明运费由谁承担"
              open={false}
              suffixIcon={null}
            />
          </Form.Item>

          <div style={{ fontSize: 13, fontWeight: 500, margin: '12px 0 8px' }}>
            判分器（给机器用）
          </div>
          <Form.List name="scorers">
            {(fields, { add, remove }) => (
              <div
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                {fields.map((field) => {
                  const type = watchedScorers?.[field.name]?.type;
                  return (
                    <div
                      key={field.key}
                      style={{ border: BORDER, borderRadius: 4, padding: 12 }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          gap: 8,
                          alignItems: 'flex-start',
                        }}
                      >
                        <Form.Item
                          name={[field.name, 'type']}
                          rules={[
                            { required: true, message: '选择判分器类型' },
                          ]}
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
                          <Form.Item
                            name={[field.name, 'all']}
                            label="必须全部命中"
                            style={{ marginBottom: 8 }}
                          >
                            <Select
                              mode="tags"
                              placeholder="回车添加关键词"
                              open={false}
                              suffixIcon={null}
                            />
                          </Form.Item>
                          <Form.Item
                            name={[field.name, 'min_ratio']}
                            label="或：命中比例下限"
                            style={{ marginBottom: 0 }}
                          >
                            <InputNumber
                              min={0.1}
                              max={1}
                              step={0.1}
                              placeholder="0.8"
                              style={{ width: 160 }}
                            />
                          </Form.Item>
                        </>
                      )}

                      {type === 'regex' && (
                        <Form.Item
                          name={[field.name, 'pattern']}
                          label="正则"
                          style={{ marginBottom: 0 }}
                        >
                          <Input placeholder="7\s*天" />
                        </Form.Item>
                      )}

                      {type === 'json_schema' && (
                        <Form.Item
                          name={[field.name, 'schema']}
                          label="JSON Schema"
                          style={{ marginBottom: 0 }}
                        >
                          <Input.TextArea
                            rows={4}
                            placeholder='{"type":"object","required":["order_id"]}'
                          />
                        </Form.Item>
                      )}

                      {type === 'llm_judge' && (
                        <>
                          <Form.Item
                            name={[field.name, 'rubric']}
                            label="评分标准"
                            style={{ marginBottom: 8 }}
                          >
                            <Input.TextArea
                              rows={3}
                              placeholder="回答必须给出退货时限与运费承担方，缺一扣 50 分"
                            />
                          </Form.Item>
                          <div style={{ display: 'flex', gap: 12 }}>
                            <Form.Item
                              name={[field.name, 'threshold']}
                              label="通过阈值"
                              style={{ marginBottom: 0 }}
                            >
                              <InputNumber
                                min={0}
                                max={100}
                                placeholder="70"
                                style={{ width: 120 }}
                              />
                            </Form.Item>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
                <Button
                  size="small"
                  icon={<PlusOutlined />}
                  onClick={() => add({ type: 'keyword' })}
                >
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
          onFinish={(values) =>
            importCaseMutation.mutate(values.message_id.trim())
          }
        >
          <Form.Item
            name="message_id"
            label="消息 ID"
            extra="填被点踩的那条助手消息 ID（Agent IDE 轨迹里可见）；会用同轮的提问生成用例草稿"
            rules={[{ required: true, message: '请填写消息 ID' }]}
          >
            <Input placeholder="如 217" />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={importCaseMutation.isPending}
          >
            生成用例
          </Button>
        </Form>
      </Modal>
    </div>
  );
}
