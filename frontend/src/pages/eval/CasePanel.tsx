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
  Tag,
  message,
} from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  ImportOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { StatusTag } from '@/components/StatusTag';
import { evalApi } from '@/service/eval';
import type {
  EvalCase,
  EvalChunkLabel,
  EvalDatasetMode,
  EvalDatasetTarget,
  EvalScorer,
  EvalScorerType,
} from '@/service/eval';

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

interface LabelFormValue {
  slice_id: string;
  document_id?: string;
  grade?: number;
}

interface CaseFormValues {
  input: string;
  keywords?: string[];
  must_not?: string[];
  points?: string[];
  scorers?: ScorerFormValue[];
  /** 检索评测的 chunk 级标注 */
  labels?: LabelFormValue[];
}

function emptyCaseValues(): CaseFormValues {
  return {
    input: '',
    keywords: [],
    must_not: [],
    points: [],
    scorers: [],
    labels: [],
  };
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

/** 表单值 -> 接口 payload：空行丢弃、id 去空格（标注是检索评测的唯一输入） */
function toLabels(list?: LabelFormValue[]): EvalChunkLabel[] {
  return (list ?? [])
    .filter((item) => item && String(item.slice_id ?? '').trim() !== '')
    .map((item) => {
      const label: EvalChunkLabel = {
        slice_id: String(item.slice_id).trim(),
        grade: item.grade ?? 1,
      };
      const documentID = String(item.document_id ?? '').trim();
      if (documentID !== '') label.document_id = documentID;
      return label;
    });
}

/** 标注摘要：按相关度分级聚合成一行（表格列用） */
function gradeSummary(labels: EvalChunkLabel[]): string {
  const counts: Record<number, number> = { 2: 0, 1: 0, 0: 0 };
  for (const label of labels) {
    counts[label.grade ?? 1] = (counts[label.grade ?? 1] ?? 0) + 1;
  }
  const parts: string[] = [];
  if (counts[2]) parts.push(`高度 ${counts[2]}`);
  if (counts[1]) parts.push(`相关 ${counts[1]}`);
  if (counts[0]) parts.push(`无关 ${counts[0]}`);
  return parts.join(' / ') || '—';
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
  /** 1 对话评测（判分器）/ 2 检索评测（chunk 标注） */
  mode?: EvalDatasetMode;
  /** 评测目标：1 智能体（缺省）/ 2 工作流（用例输入是 JSON 对象） */
  target?: EvalDatasetTarget;
}

/**
 * 用例 Tab：筛选 + 用例表 + 新建/编辑 Drawer + 点踩转用例。
 * 数据自洽：只依赖 datasetId；保存后同时失效数据集列表（case_count 会变）。
 * 两种评测类型的「期望」形态不同：对话评测配判分器，检索评测标相关切片。
 */
export function CasePanel({ datasetId, mode = 1, target = 1 }: Props) {
  /** 目标是工作流：用例输入是开始节点的入参 JSON，空对象也要能跑 */
  const isWorkflow = target === 2;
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
      // 检索评测只存标注；对话评测存「期望 + 判分器」
      if (mode === 2) {
        const labels = toLabels(values.labels);
        if (caseDrawer.editing) {
          return evalApi.updateCase({
            case_id: caseDrawer.editing.id,
            input: values.input,
            labels,
          });
        }
        return evalApi.createCase({
          dataset_id: datasetId,
          input: values.input,
          labels,
        });
      }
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
      labels: (item.labels ?? []).map((label) => ({
        slice_id: String(label.slice_id),
        document_id: label.document_id ? String(label.document_id) : undefined,
        grade: label.grade ?? 1,
      })),
    });
  };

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
        <div className="case-list">
          <EmptyState
            padding={36}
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
        </div>
      ) : (
        <div className="case-list">
          <div className="cx-head">
            <span className="cx-cell">用例输入</span>
            <span className="cx-cell">
              {mode === 2 ? '相关标注' : '判分器'}
            </span>
            <span className="cx-cell">来源</span>
            <span className="cx-cell">启用</span>
            <span className="cx-cell cx-cell-right">操作</span>
          </div>
          {filteredCases.map((item) => {
            const off = item.enabled === false;
            const scorers = item.scorers ?? [];
            const labels = item.labels ?? [];
            return (
              <div key={item.id} className={`cx-row${off ? ' off' : ''}`}>
                <span className="cx-cell cx-input" title={item.input}>
                  {item.input}
                </span>
                <div className="cx-cell cx-main cx-judges">
                  {mode === 2 ? (
                    labels.length === 0 ? (
                      <span className="cell-muted">未标注</span>
                    ) : (
                      <span className="cx-scorer-sum">
                        {labels.length} 条 · {gradeSummary(labels)}
                      </span>
                    )
                  ) : scorers.length === 0 ? (
                    <span className="cell-muted">未配置</span>
                  ) : (
                    scorers.map((scorer, index) => (
                      <span
                        key={`${scorer.type}-${index}`}
                        className="cx-scorer"
                      >
                        <Tag
                          color={SCORER_META[scorer.type]?.tone}
                          style={{ marginInlineEnd: 6 }}
                        >
                          {SCORER_META[scorer.type]?.label ?? scorer.type}
                        </Tag>
                        <span className="cx-scorer-sum">
                          {scorerSummary(scorer)}
                        </span>
                      </span>
                    ))
                  )}
                </div>
                <span className="cx-cell">
                  {item.source === 2 ? (
                    <StatusTag tone="purple">点踩</StatusTag>
                  ) : (
                    <span className="cell-muted">手写</span>
                  )}
                </span>
                <span className="cx-cell">
                  <Switch
                    size="small"
                    checked={!off}
                    onChange={(checked) =>
                      toggleCaseMutation.mutate({
                        id: item.id,
                        enabled: checked,
                      })
                    }
                  />
                </span>
                <div className="cx-cell cx-actions">
                  <Button
                    type="text"
                    size="small"
                    aria-label="编辑用例"
                    icon={<EditOutlined style={{ fontSize: 12 }} />}
                    onClick={() => openEditCase(item)}
                  />
                  <Button
                    type="text"
                    size="small"
                    danger
                    aria-label="删除用例"
                    icon={<DeleteOutlined style={{ fontSize: 12 }} />}
                    onClick={() =>
                      Modal.confirm({
                        title: '删除这个用例？',
                        content: '软删，可重新创建；不会影响已跑过的评测结果。',
                        okText: '删除',
                        okButtonProps: { danger: true },
                        cancelText: '取消',
                        onOk: () => deleteCaseMutation.mutate(item.id),
                      })
                    }
                  />
                </div>
              </div>
            );
          })}
        </div>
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
            label={isWorkflow ? '工作流入参（JSON 对象）' : '用户输入'}
            rules={[
              {
                required: true,
                message: isWorkflow ? '请填写工作流入参' : '请填写用户输入',
              },
              {
                validator: async (_rule, value: string) => {
                  if (!isWorkflow || !value) return;
                  try {
                    const parsed: unknown = JSON.parse(value);
                    if (
                      typeof parsed !== 'object' ||
                      parsed === null ||
                      Array.isArray(parsed)
                    ) {
                      throw new Error('not object');
                    }
                  } catch {
                    throw new Error('入参必须是 JSON 对象，如 {"q": "hello"}');
                  }
                },
              },
            ]}
          >
            <Input.TextArea
              rows={3}
              placeholder={
                isWorkflow
                  ? '{"q": "hello"}（= 开始节点声明的入参）'
                  : '发给智能体的问题'
              }
            />
          </Form.Item>

          {mode === 1 && (
            <>
              <div
                style={{ fontSize: 13, fontWeight: 500, margin: '4px 0 8px' }}
              >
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

              <div
                style={{ fontSize: 13, fontWeight: 500, margin: '12px 0 8px' }}
              >
                判分器（给机器用）
              </div>
              <Form.List name="scorers">
                {(fields, { add, remove }) => (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    {fields.map((field) => {
                      const type = watchedScorers?.[field.name]?.type;
                      return (
                        <div
                          key={field.key}
                          style={{
                            border: BORDER,
                            borderRadius: 4,
                            padding: 12,
                          }}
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
                              <Select
                                placeholder="类型"
                                options={SCORER_OPTIONS}
                              />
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
            </>
          )}

          {mode === 2 && (
            <>
              <div
                style={{ fontSize: 13, fontWeight: 500, margin: '4px 0 8px' }}
              >
                相关切片标注
              </div>
              <div className="detail-muted" style={{ marginBottom: 8 }}>
                命中这些切片才算召回正确；未标注的用例不进 hit@k / MRR@k
                的分母。
              </div>
              <Form.List name="labels">
                {(fields, { add, remove }) => (
                  <>
                    {fields.map((field) => (
                      <div
                        key={field.key}
                        style={{ display: 'flex', gap: 8, marginBottom: 8 }}
                      >
                        <Form.Item name={[field.name, 'slice_id']} noStyle>
                          <Input size="small" placeholder="切片 ID" />
                        </Form.Item>
                        <Form.Item name={[field.name, 'document_id']} noStyle>
                          <Input
                            size="small"
                            placeholder="文档 ID（可选）"
                            style={{ width: 150 }}
                          />
                        </Form.Item>
                        <Form.Item name={[field.name, 'grade']} noStyle>
                          <Select
                            size="small"
                            style={{ width: 108 }}
                            options={[
                              { value: 2, label: '高度相关' },
                              { value: 1, label: '相关' },
                              { value: 0, label: '无关' },
                            ]}
                          />
                        </Form.Item>
                        <Button
                          size="small"
                          type="text"
                          danger
                          icon={<DeleteOutlined />}
                          onClick={() => remove(field.name)}
                        />
                      </div>
                    ))}
                    <Button
                      size="small"
                      type="dashed"
                      icon={<PlusOutlined />}
                      onClick={() => add({ grade: 1 })}
                    >
                      添加标注
                    </Button>
                  </>
                )}
              </Form.List>
            </>
          )}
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
