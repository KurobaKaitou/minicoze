import { useState } from 'react';
import { Button, Form, Input, Modal, Segmented, Select, Tooltip } from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import type {
  EvalDataset,
  EvalDatasetMode,
  EvalDatasetTarget,
} from '@/service/eval';
import { EVAL_TARGET } from '@/service/eval';
import { formatTime } from '@/utils/format';
import { MODE_META, modeOf } from './metrics';

export interface DatasetFormValues {
  name: string;
  description?: string;
  /** 1 对话评测 / 2 检索评测 */
  mode: EvalDatasetMode;
  /** mode=2：检索哪几个知识库 */
  knowledge_ids?: string[];
  /** 1 智能体（缺省）/ 2 工作流 */
  target_type?: EvalDatasetTarget;
  /** target_type=2 必填 */
  workflow_id?: string;
}

interface Props {
  datasets: EvalDataset[];
  activeId: string;
  /** 还没选智能体时给引导空态 */
  hasAgent: boolean;
  loading: boolean;
  saving: boolean;
  /** 检索评测建库时要选知识库 */
  knowledgeOptions: { value: string; label: string }[];
  /** 建库时可选「评测哪个工作流」（只用已发布版本） */
  workflows: { id: string; name: string }[];
  onSelect: (id: string) => void;
  /** resolve = 保存成功（弹窗由本组件收起）；reject = 失败（弹窗保留，错误提示走 mutation onError） */
  onCreate: (values: DatasetFormValues) => Promise<unknown>;
  onUpdate: (
    dataset: EvalDataset,
    values: DatasetFormValues,
  ) => Promise<unknown>;
  onDelete: (dataset: EvalDataset) => void;
}

/**
 * 左列数据集：按类型分组（对话 / 检索），组头带计数与快捷新建。
 *
 * 类型是数据集的属性而不是页面的模式 —— 这样同一页只有一套骨架，
 * 指标列、运行参数、用例表单按类型切换，不会长出两套并行的 UI。
 * 卡片操作按钮悬停显现，平时保持列表安静。
 */
export function DatasetList({
  datasets,
  activeId,
  hasAgent,
  loading,
  saving,
  knowledgeOptions,
  workflows,
  onSelect,
  onCreate,
  onUpdate,
  onDelete,
}: Props) {
  const [modal, setModal] = useState<{
    open: boolean;
    editing: EvalDataset | null;
  }>({
    open: false,
    editing: null,
  });
  const [form] = Form.useForm<DatasetFormValues>();
  const watchedMode = Form.useWatch('mode', form) ?? 1;
  /** 评测目标：智能体 / 工作流（建库即定死） */
  const watchedTarget: EvalDatasetTarget =
    Form.useWatch('target_type', form) ?? EVAL_TARGET.AGENT;

  /** 新建时可预选类型（组头 + 按钮传入）；缺省对话评测 + 智能体 */
  const openCreate = (mode: EvalDatasetMode = 1) => {
    setModal({ open: true, editing: null });
    form.setFieldsValue({
      name: '',
      description: '',
      mode,
      knowledge_ids: [],
      target_type: EVAL_TARGET.AGENT,
      workflow_id: '',
    });
  };

  const openEdit = (dataset: EvalDataset) => {
    setModal({ open: true, editing: dataset });
    form.setFieldsValue({
      name: dataset.name,
      description: dataset.description,
      mode: modeOf(dataset.mode),
      knowledge_ids: dataset.knowledge_ids ?? [],
      target_type: (dataset.target_type ??
        EVAL_TARGET.AGENT) as EvalDatasetTarget,
      workflow_id: dataset.workflow_id ?? '',
    });
  };
  const workflowNameOf = (id?: string) =>
    workflows.find((w) => w.id === id)?.name ?? '';

  const groups: { mode: EvalDatasetMode; items: EvalDataset[] }[] = [
    { mode: 1, items: datasets.filter((item) => modeOf(item.mode) === 1) },
    { mode: 2, items: datasets.filter((item) => modeOf(item.mode) === 2) },
  ];

  const renderCard = (dataset: EvalDataset) => {
    const active = dataset.id === activeId;
    return (
      <div
        key={dataset.id}
        className={`dataset-card${active ? ' active' : ''}`}
        onClick={() => onSelect(dataset.id)}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span className="dataset-card-name" title={dataset.name}>
            {dataset.name}
          </span>
          <div className="dataset-card-actions">
            <Button
              type="text"
              size="small"
              aria-label="编辑数据集"
              icon={<EditOutlined style={{ fontSize: 12 }} />}
              onClick={(e) => {
                e.stopPropagation();
                openEdit(dataset);
              }}
            />
            <Button
              type="text"
              size="small"
              danger
              aria-label="删除数据集"
              icon={<DeleteOutlined style={{ fontSize: 12 }} />}
              onClick={(e) => {
                e.stopPropagation();
                Modal.confirm({
                  title: `删除数据集「${dataset.name}」？`,
                  content: '会连同其下用例一起软删。',
                  okText: '删除',
                  okButtonProps: { danger: true },
                  cancelText: '取消',
                  onOk: () => onDelete(dataset),
                });
              }}
            />
          </div>
        </div>
        <div className="dataset-card-meta">
          {dataset.target_type === EVAL_TARGET.WORKFLOW ? (
            <span title="评测目标是工作流：用例输入是开始节点的入参 JSON">
              工作流
              {workflowNameOf(dataset.workflow_id)
                ? ` · ${workflowNameOf(dataset.workflow_id)}`
                : ''}
              {' · '}
            </span>
          ) : null}
          {(dataset.case_count ?? 0) > 0
            ? `${dataset.case_count} 个用例`
            : '还没有用例'}
          {' · '}
          {formatTime(dataset.updated_at)}
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {!hasAgent ? (
        <EmptyState description="先选择空间与智能体" padding={40} />
      ) : loading ? (
        <EmptyState description="加载中…" padding={40} />
      ) : (
        groups.map((group) => (
          <div
            key={group.mode}
            style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
          >
            <div className="dataset-group-head">
              <span className="dataset-group-title">
                {MODE_META[group.mode].label}评测
              </span>
              <span className="dataset-group-count">{group.items.length}</span>
              <Tooltip title={`新建${MODE_META[group.mode].label}评测数据集`}>
                <Button
                  type="text"
                  size="small"
                  className="dataset-group-add"
                  aria-label={`新建${MODE_META[group.mode].label}评测数据集`}
                  icon={<PlusOutlined style={{ fontSize: 12 }} />}
                  onClick={() => openCreate(group.mode)}
                />
              </Tooltip>
            </div>
            {group.items.length === 0 ? (
              <div className="dataset-empty-hint">
                {group.mode === 1 ? '端到端跑版本' : '只跑召回，不耗 token'}
                ；还没有数据集
              </div>
            ) : (
              group.items.map(renderCard)
            )}
          </div>
        ))
      )}

      {hasAgent && !loading && (
        <Button
          size="small"
          type="dashed"
          icon={<PlusOutlined />}
          onClick={() => openCreate(1)}
        >
          新建数据集
        </Button>
      )}

      <Modal
        title={modal.editing ? '编辑数据集' : '新建数据集'}
        open={modal.open}
        onCancel={() => setModal({ open: false, editing: null })}
        footer={null}
        width={520}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{
            name: '',
            description: '',
            mode: 1,
            knowledge_ids: [],
            target_type: EVAL_TARGET.AGENT,
            workflow_id: '',
          }}
          onFinish={async (values) => {
            // 目标是工作流时：mode 固定在「对话/执行评测」，不带检索目标
            const isWorkflow = values.target_type === EVAL_TARGET.WORKFLOW;
            const mode = isWorkflow ? 1 : (values.mode ?? 1);
            const payload: DatasetFormValues = {
              name: values.name,
              description: values.description,
              mode,
              knowledge_ids: mode === 2 ? (values.knowledge_ids ?? []) : [],
              target_type: isWorkflow
                ? EVAL_TARGET.WORKFLOW
                : EVAL_TARGET.AGENT,
              workflow_id: isWorkflow ? (values.workflow_id ?? '') : '',
            };
            try {
              if (modal.editing) await onUpdate(modal.editing, payload);
              else await onCreate(payload);
            } catch {
              return; // 保存失败：弹窗保留，错误提示由 mutation onError 统一 toast
            }
            setModal({ open: false, editing: null });
          }}
        >
          <Form.Item
            name="name"
            label="数据集名称"
            rules={[{ required: true, message: '请填写数据集名称' }]}
          >
            <Input placeholder="如 退货问答回归集" maxLength={64} />
          </Form.Item>
          <Form.Item
            name="target_type"
            label="评测目标"
            extra={
              modal.editing
                ? '评测目标建库后不可修改'
                : '智能体 = 跑一次对话；工作流 = 用开始节点入参跑一次已发布的工作流'
            }
          >
            <Segmented
              disabled={!!modal.editing}
              options={[
                { value: EVAL_TARGET.AGENT, label: '智能体' },
                { value: EVAL_TARGET.WORKFLOW, label: '工作流' },
              ]}
            />
          </Form.Item>
          {watchedTarget === EVAL_TARGET.WORKFLOW && (
            <Form.Item
              name="workflow_id"
              label="评测哪个工作流"
              rules={[{ required: true, message: '请选择工作流' }]}
              extra="只用它的已发布版本；没发布过的工作流跑不了评测"
            >
              <Select
                disabled={!!modal.editing}
                showSearch
                optionFilterProp="label"
                placeholder="选择工作流"
                options={workflows.map((w) => ({ value: w.id, label: w.name }))}
                notFoundContent={
                  <span style={{ fontSize: 12 }}>该空间还没有工作流</span>
                }
              />
            </Form.Item>
          )}
          {watchedTarget !== EVAL_TARGET.WORKFLOW && (
            <Form.Item
              name="mode"
              label="评测类型"
              extra={
                modal.editing
                  ? '评测类型与检索目标建库后不可修改（历史 run 的口径依赖它）'
                  : '对话评测跑智能体版本；检索评测只跑召回，算 hit@k / MRR@k / recall@k / nDCG@k'
              }
            >
              <Segmented
                disabled={!!modal.editing}
                options={[
                  { value: 1, label: '对话评测' },
                  { value: 2, label: '检索评测' },
                ]}
              />
            </Form.Item>
          )}
          {watchedMode === 2 && (
            <Form.Item
              name="knowledge_ids"
              label="检索哪些知识库"
              rules={[{ required: true, message: '至少选一个知识库' }]}
            >
              <Select
                mode="multiple"
                disabled={!!modal.editing}
                placeholder="选择知识库"
                options={knowledgeOptions}
                notFoundContent={
                  <span style={{ fontSize: 12 }}>该空间还没有知识库</span>
                }
              />
            </Form.Item>
          )}
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} placeholder="这组用例覆盖什么场景" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={saving}>
            {modal.editing ? '保存' : '创建'}
          </Button>
        </Form>
      </Modal>
    </div>
  );
}
