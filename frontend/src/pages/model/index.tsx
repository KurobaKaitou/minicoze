import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Spin,
  Switch,
  Table,
  Typography,
} from 'antd';
import type { TableProps } from 'antd';
import {
  CaretRightOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatusTag } from '@/components/StatusTag';
import type { StatusTone } from '@/components/StatusTag';
import { modelApi, providerApi } from '@/service/model';
import { formatTokens } from '@/utils/format';
import type {
  ApiProtocol,
  ModelCapability,
  ModelInfo,
  ModelParamMeta,
  ModelPricing,
  ModelProviderDraft,
  ModelProviderInfo,
  ModelType,
  ProviderProtocol,
} from '@/service/types';

const PROTOCOL_META: Record<
  ProviderProtocol,
  { label: string; tone: StatusTone; baseUrlPlaceholder: string }
> = {
  openai: {
    label: 'OpenAI 兼容',
    tone: 'green',
    baseUrlPlaceholder: 'https://api.deepseek.com/v1',
  },
  ollama: {
    label: 'Ollama',
    tone: 'purple',
    baseUrlPlaceholder: 'http://127.0.0.1:11434',
  },
};

const API_PROTOCOL_LABELS: Record<ApiProtocol, string> = {
  'openai-completions': 'Chat Completions',
  'openai-responses': 'Responses',
};

const TYPE_META: Record<ModelType, { label: string; tone: StatusTone }> = {
  0: { label: 'LLM', tone: 'blue' },
  1: { label: 'Embedding', tone: 'teal' },
  2: { label: 'Rerank', tone: 'purple' },
};

const PARAM_TYPE_TONES: Record<string, StatusTone> = {
  float: 'blue',
  int: 'teal',
  bool: 'purple',
};

const CAPABILITY_ITEMS: { key: keyof ModelCapability; label: string }[] = [
  { key: 'function_call', label: 'Function Call' },
  { key: 'json_output', label: 'JSON 输出' },
  { key: 'multi_modal', label: '多模态' },
  { key: 'image_understanding', label: '图像理解' },
];

const SOURCE_META: Record<ModelInfo['source'], { label: string; tone: StatusTone }> = {
  1: { label: '同步', tone: 'teal' },
  2: { label: '手动', tone: 'neutral' },
};

interface ProviderFormValues {
  name: string;
  protocol: ProviderProtocol;
  api_protocol: ApiProtocol;
  base_url: string;
  api_key?: string;
}

interface ModelFormValues {
  name?: string;
  display_name?: string;
  type: ModelType;
  context_window?: number;
  max_output_tokens?: number;
  function_call?: boolean;
  json_output?: boolean;
  multi_modal?: boolean;
  image_understanding?: boolean;
  input_per_1m?: number;
  output_per_1m?: number;
}

function readCapability(v: ModelFormValues): ModelCapability {
  const cap: ModelCapability = {};
  if (v.function_call) cap.function_call = true;
  if (v.json_output) cap.json_output = true;
  if (v.multi_modal) cap.multi_modal = true;
  if (v.image_understanding) cap.image_understanding = true;
  return cap;
}
/**
 * 定价：阶段 7 起后端按结构化对象（USD / 1M tokens）收发，
 * 不再是 jsonb 字符串。两项都 <=0 就写 {} —— 后端收到空对象会清空定价。
 */
function writePricing(v: ModelFormValues): ModelPricing {
  const inputPer1M = v.input_per_1m ?? 0;
  const outputPer1M = v.output_per_1m ?? 0;
  if (inputPer1M <= 0 && outputPer1M <= 0) return {};
  return { input: inputPer1M, output: outputPer1M };
}

/** 反解定价对象：字段缺省当未配置 */
function readPricing(pricing?: ModelPricing): {
  input_per_1m?: number;
  output_per_1m?: number;
} {
  return {
    input_per_1m: pricing?.input || undefined,
    output_per_1m: pricing?.output || undefined,
  };
}

/** 能力开关选项：左标签右开关，接受 Form 注入的 value/onChange */
function CapabilitySwitch({
  value,
  onChange,
  label,
}: {
  value?: boolean;
  onChange?: (v: boolean) => void;
  label: string;
}) {
  return (
    <div className="capability-item">
      <span style={{ fontSize: 13 }}>{label}</span>
      <Switch size="small" checked={value} onChange={onChange} />
    </div>
  );
}

/** 参数卡片的展示文案：范围 · 默认值（类型单独以 Tag 展示） */
function describeParam(p: ModelParamMeta): string {
  const parts: string[] = [];
  if (p.min !== undefined && p.max !== undefined) {
    parts.push(`范围 ${p.min} ~ ${p.max}`);
  } else if (p.min !== undefined) {
    parts.push(`最小 ${p.min}`);
  } else if (p.max !== undefined) {
    parts.push(`最大 ${p.max}`);
  }
  if (p.default !== undefined) {
    parts.push(`默认 ${p.default}`);
  }
  return parts.join(' · ') || '无约束';
}

export function ModelPage() {
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  const { data: providers = [], isLoading: providersLoading } = useQuery({
    queryKey: ['model-providers'],
    queryFn: providerApi.list,
  });
  const { data: models = [], isLoading: modelsLoading } = useQuery({
    queryKey: ['models'],
    queryFn: modelApi.list,
  });

  // 供应商弹窗（新建 / 编辑共用）
  const [providerModal, setProviderModal] = useState<{
    open: boolean;
    editing: ModelProviderInfo | null;
  }>({ open: false, editing: null });
  const [providerForm] = Form.useForm<ProviderFormValues>();
  const watchedProtocol = Form.useWatch('protocol', providerForm);

  // 模型弹窗（手动添加 / 编辑，绑定在某个供应商下）
  const [modelModal, setModelModal] = useState<{
    open: boolean;
    provider: ModelProviderInfo | null;
    editing: ModelInfo | null;
  }>({ open: false, provider: null, editing: null });
  const [modelForm] = Form.useForm<ModelFormValues>();

  const [syncingId, setSyncingId] = useState<string | null>(null);
  /** 供应商卡片折叠状态（localStorage 持久化，跨页面切换保留） */
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('model-provider-collapsed');
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set();
    }
  });
  const toggleCollapsed = (id: string) =>
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(
          'model-provider-collapsed',
          JSON.stringify([...next]),
        );
      } catch {
        // 存储不可用时静默降级为仅内存态
      }
      return next;
    });

  const invalidateModels = () =>
    queryClient.invalidateQueries({ queryKey: ['models'] });
  const invalidateProviders = () => {
    queryClient.invalidateQueries({ queryKey: ['model-providers'] });
    invalidateModels(); // 供应商变更会级联影响模型列表展示
  };

  // ---------- 供应商 mutations ----------

  const saveProviderMutation = useMutation({
    mutationFn: (values: ProviderFormValues) => {
      const payload: ModelProviderDraft = {
        name: values.name.trim(),
        protocol: values.protocol,
        // ollama 无 API 面之分，固定占位
        api_protocol:
          values.protocol === 'ollama'
            ? 'openai-completions'
            : values.api_protocol,
        base_url: values.base_url?.trim() ?? '',
        api_key: values.api_key || undefined,
      };
      const editing = providerModal.editing;
      return editing
        ? providerApi.update({ ...payload, provider_id: editing.provider_id })
        : providerApi.create(payload);
    },
    onSuccess: (_, values) => {
      invalidateProviders();
      setProviderModal({ open: false, editing: null });
      message.success(
        providerModal.editing
          ? '供应商已保存'
          : `供应商「${values.name}」已添加，点击「同步模型」拉取模型列表`,
      );
    },
    onError: (e) => message.error(e.message),
  });

  const toggleProviderMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      providerApi.toggle(id, enabled),
    onSuccess: invalidateProviders,
    onError: (e) => message.error(e.message),
  });

  const removeProviderMutation = useMutation({
    mutationFn: (id: string) => providerApi.remove(id),
    onSuccess: () => {
      invalidateProviders();
      message.success('供应商及其模型已删除');
    },
    onError: (e) => message.error(e.message),
  });

  const syncProviderMutation = useMutation({
    mutationFn: (id: string) => providerApi.sync(id),
    onSuccess: (r) => {
      invalidateModels();
      message.success(`同步完成：新增 ${r.added} 个，已有 ${r.updated} 个`);
    },
    onError: (e) => message.error(e.message),
    onSettled: () => setSyncingId(null),
  });

  // ---------- 模型 mutations ----------

  const saveModelMutation = useMutation({
    mutationFn: (values: ModelFormValues) => {
      const provider = modelModal.provider;
      const editing = modelModal.editing;
      if (!provider && !editing) throw new Error('缺少供应商上下文');
      const capability = readCapability(values);
      if (editing) {
        return modelApi.update({
          model_id: editing.model_id,
          display_name: values.display_name?.trim() || editing.name,
          type: values.type,
          context_window: values.context_window ?? 0,
          max_output_tokens: values.max_output_tokens ?? 0,
          capability,
          pricing: writePricing(values),
        });
      }
      return modelApi.create({
        provider_id: provider!.provider_id,
        name: values.name!.trim(),
        display_name: values.display_name?.trim() || undefined,
        type: values.type,
        context_window: values.context_window ?? 0,
        max_output_tokens: values.max_output_tokens ?? 0,
        capability,
      });
    },
    onSuccess: () => {
      invalidateModels();
      setModelModal({ open: false, provider: null, editing: null });
      message.success(modelModal.editing ? '模型已保存' : '模型已添加');
    },
    onError: (e) => message.error(e.message),
  });

  const toggleModelMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      modelApi.toggle(id, enabled),
    onSuccess: invalidateModels,
    onError: (e) => message.error(e.message),
  });

  const removeModelMutation = useMutation({
    mutationFn: (id: string) => modelApi.remove(id),
    onSuccess: invalidateModels,
    onError: (e) => message.error(e.message),
  });

  // ---------- 弹窗控制 ----------

  const openCreateProvider = () => {
    setProviderModal({ open: true, editing: null });
    providerForm.setFieldsValue({
      name: '',
      protocol: 'openai',
      api_protocol: 'openai-completions',
      base_url: '',
      api_key: '',
    });
  };

  const openEditProvider = (p: ModelProviderInfo) => {
    setProviderModal({ open: true, editing: p });
    providerForm.setFieldsValue({
      name: p.name,
      protocol: p.protocol,
      api_protocol: p.api_protocol,
      base_url: p.base_url,
      api_key: '',
    });
  };

  const openAddModel = (p: ModelProviderInfo) => {
    setModelModal({ open: true, provider: p, editing: null });
    modelForm.setFieldsValue({
      name: '',
      display_name: '',
      type: 0,
      context_window: undefined,
      max_output_tokens: undefined,
      function_call: false,
      json_output: false,
      multi_modal: false,
      image_understanding: false,
      input_per_1m: undefined,
      output_per_1m: undefined,
    });
  };

  const openEditModel = (p: ModelProviderInfo, m: ModelInfo) => {
    setModelModal({ open: true, provider: p, editing: m });
    modelForm.setFieldsValue({
      name: m.name,
      display_name: m.display_name,
      type: m.type,
      context_window: m.context_window || undefined,
      max_output_tokens: m.max_output_tokens || undefined,
      function_call: Boolean(m.capability.function_call),
      json_output: Boolean(m.capability.json_output),
      multi_modal: Boolean(m.capability.multi_modal),
      image_understanding: Boolean(m.capability.image_understanding),
      ...readPricing(m.pricing),
    });
  };

  // ---------- 模型表格列（各供应商分区共用） ----------

  const modelColumns: TableProps<ModelInfo>['columns'] = [
    {
      title: '模型',
      dataIndex: 'display_name',
      render: (_, r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.display_name || r.name}</div>
          <span className="text-tertiary" style={{ fontSize: 12 }}>
            {r.name}
          </span>
        </div>
      ),
    },
    {
      title: '类型',
      dataIndex: 'type',
      width: 100,
      render: (t: ModelType) => (
        <StatusTag tone={TYPE_META[t]?.tone ?? 'neutral'}>
          {TYPE_META[t]?.label ?? t}
        </StatusTag>
      ),
    },
    {
      // 单位进表头，单元格只留数字：与「最大输出」「定价」同构
      title: '上下文（tokens）',
      dataIndex: 'context_window',
      width: 130,
      render: (v: number) =>
        v ? (
          <span className="num">{formatTokens(v)}</span>
        ) : (
          <span className="text-tertiary">未知</span>
        ),
    },
    {
      title: '最大输出（tokens）',
      dataIndex: 'max_output_tokens',
      width: 140,
      render: (v: number) =>
        v ? (
          <span className="num">{formatTokens(v)}</span>
        ) : (
          <span className="text-tertiary">未知</span>
        ),
    },
    {
      title: '定价（USD / 1M）',
      dataIndex: 'pricing',
      width: 150,
      render: (_, r) => {
        const pricing = readPricing(r.pricing);
        if (!pricing.input_per_1m && !pricing.output_per_1m) {
          // 未定价需要用户行动（去填单价才能进成本面板），用标签而非灰字
          return <StatusTag tone="warning">未定价</StatusTag>;
        }
        // 输入价 / 输出价（USD 每 1M tokens），单位在表头
        return (
          <span className="num">
            ${pricing.input_per_1m ?? 0} / ${pricing.output_per_1m ?? 0}
          </span>
        );
      },
    },
    {
      title: '能力',
      dataIndex: 'capability',
      width: 190,
      render: (cap: ModelCapability) => {
        const enabled = CAPABILITY_ITEMS.filter((item) => cap?.[item.key]);
        return enabled.length === 0 ? (
          <span className="text-tertiary">-</span>
        ) : (
          <Flex gap={4} wrap>
            {enabled.map((item) => (
              <StatusTag key={item.key} tone="neutral">
                {item.label}
              </StatusTag>
            ))}
          </Flex>
        );
      },
    },
    {
      title: '来源',
      dataIndex: 'source',
      width: 80,
      render: (s: ModelInfo['source']) => (
        <StatusTag tone={SOURCE_META[s]?.tone ?? 'neutral'}>
          {SOURCE_META[s]?.label ?? s}
        </StatusTag>
      ),
    },
    {
      title: '启用',
      dataIndex: 'status',
      width: 80,
      render: (_, r) => (
        <Switch
          checked={r.status === 1}
          loading={toggleModelMutation.isPending}
          onChange={(v) =>
            toggleModelMutation.mutate({ id: r.model_id, enabled: v })
          }
        />
      ),
    },
    {
      title: '操作',
      width: 110,
      render: (_, r) => (
        <>
          <Button
            type="text"
            size="small"
            onClick={() => {
              const p = providers.find((x) => x.provider_id === r.provider_id);
              if (p) openEditModel(p, r);
            }}
          >
            编辑
          </Button>
          <Popconfirm
            title="删除模型"
            description="删除后引用它的智能体将无法使用，确定？"
            okText="删除"
            okButtonProps={{ danger: true }}
            onConfirm={() => removeModelMutation.mutate(r.model_id)}
          >
            <Button type="text" danger size="small" icon={<DeleteOutlined />} />
          </Popconfirm>
        </>
      ),
    },
  ];

  const isLoading = providersLoading || modelsLoading;

  return (
    <div className="page">
      <PageHeader
        title="模型服务"
        subtitle="先接入模型供应商（base_url + API Key），再从供应商同步模型；智能体只能选择「已启用」的模型"
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={openCreateProvider}
          >
            添加供应商
          </Button>
        }
      />

      {isLoading ? (
        <div className="page-loading">
          <Spin size="large" />
        </div>
      ) : providers.length === 0 ? (
        <div className="table-card">
          <EmptyState description="还没有模型供应商，先添加一个吧" />
        </div>
      ) : (
        providers.map((p) => {
          const meta = PROTOCOL_META[p.protocol];
          const providerModels = models.filter(
            (m) => m.provider_id === p.provider_id,
          );
          const collapsed = collapsedIds.has(p.provider_id);
          const enabledCount = providerModels.filter(
            (m) => m.status === 1,
          ).length;
          return (
            <div className="provider-card" key={p.provider_id}>
              <div className="provider-card-header">
                <Flex
                  vertical
                  gap={4}
                  style={{ cursor: 'pointer', minWidth: 0 }}
                  onClick={() => toggleCollapsed(p.provider_id)}
                >
                  <Flex align="center" gap={8} wrap>
                    <CaretRightOutlined
                      style={{
                        color: 'var(--mc-text-tertiary)',
                        fontSize: 12,
                        transform: collapsed ? 'none' : 'rotate(90deg)',
                        transition: 'transform 120ms ease',
                      }}
                    />
                    <Typography.Text strong style={{ fontSize: 15 }}>
                      {p.name}
                    </Typography.Text>
                    <StatusTag tone={meta?.tone ?? 'neutral'}>
                      {meta?.label ?? p.protocol}
                    </StatusTag>
                    {p.protocol === 'openai' && (
                      <StatusTag tone="neutral">
                        {API_PROTOCOL_LABELS[p.api_protocol]}
                      </StatusTag>
                    )}
                    <Typography.Text
                      type="secondary"
                      style={{ fontSize: 12 }}
                    >
                      {providerModels.length} 个模型
                      {providerModels.length > 0 &&
                        ` · ${enabledCount} 启用`}
                    </Typography.Text>
                  </Flex>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {p.base_url}
                    {p.api_key_masked ? ` · ${p.api_key_masked}` : ''}
                  </Typography.Text>
                </Flex>
                <Flex gap={8} align="center" wrap>
                  <Switch
                    checked={p.status === 1}
                    checkedChildren="启用"
                    unCheckedChildren="停用"
                    loading={toggleProviderMutation.isPending}
                    onChange={(v) =>
                      toggleProviderMutation.mutate({
                        id: p.provider_id,
                        enabled: v,
                      })
                    }
                  />
                  <Button
                    size="small"
                    icon={<SyncOutlined />}
                    loading={syncingId === p.provider_id}
                    onClick={() => {
                      setSyncingId(p.provider_id);
                      syncProviderMutation.mutate(p.provider_id);
                    }}
                  >
                    同步模型
                  </Button>
                  <Button
                    size="small"
                    icon={<PlusOutlined />}
                    onClick={() => openAddModel(p)}
                  >
                    添加模型
                  </Button>
                  <Button
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => openEditProvider(p)}
                  />
                  <Popconfirm
                    title="删除供应商"
                    description={`将同时删除「${p.name}」下所有模型，确定？`}
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    onConfirm={() =>
                      removeProviderMutation.mutate(p.provider_id)
                    }
                  >
                    <Button danger size="small" icon={<DeleteOutlined />} />
                  </Popconfirm>
                </Flex>
              </div>
              {collapsed ? (
                <div className="provider-card-summary">
                  {providerModels.length === 0
                    ? '暂无模型，展开后可同步或添加'
                    : `已折叠 ${providerModels.length} 个模型（${enabledCount} 个启用）`}
                </div>
              ) : (
                <Table
                  columns={modelColumns}
                  dataSource={providerModels}
                  rowKey="model_id"
                  pagination={false}
                  size="small"
                  locale={{
                    emptyText: (
                      <EmptyState description="还没有模型，点击「同步模型」从供应商拉取，或手动添加" />
                    ),
                  }}
                />
              )}
            </div>
          );
        })
      )}

      {/* 供应商 新建/编辑 弹窗 */}
      <Modal
        title={providerModal.editing ? '编辑供应商' : '添加供应商'}
        open={providerModal.open}
        onCancel={() => setProviderModal({ open: false, editing: null })}
        footer={null}
        width={520}
        destroyOnHidden
      >
        <Form
          form={providerForm}
          layout="vertical"
          onFinish={(v) => saveProviderMutation.mutate(v)}
        >
          <Form.Item
            name="name"
            label="供应商名称"
            rules={[{ required: true, message: '请输入供应商名称' }]}
          >
            <Input placeholder="如 DeepSeek 官方 / 本地 Ollama" />
          </Form.Item>
          <div className="form-grid-2">
            <Form.Item
              name="protocol"
              label="协议族"
              rules={[{ required: true, message: '请选择协议族' }]}
            >
              <Select
                options={Object.entries(PROTOCOL_META).map(([value, meta]) => ({
                  value,
                  label: meta.label,
                }))}
              />
            </Form.Item>
            {watchedProtocol === 'openai' && (
              <Form.Item name="api_protocol" label="API 协议">
                <Select
                  options={Object.entries(API_PROTOCOL_LABELS).map(
                    ([value, label]) => ({ value, label }),
                  )}
                />
              </Form.Item>
            )}
          </div>
          <Form.Item
            name="base_url"
            label="Base URL"
            rules={[{ required: true, message: '请输入 Base URL' }]}
          >
            <Input
              placeholder={
                PROTOCOL_META[watchedProtocol ?? 'openai']?.baseUrlPlaceholder
              }
            />
          </Form.Item>
          <Form.Item name="api_key" label="API Key">
            <Input.Password
              placeholder={
                providerModal.editing
                  ? '留空则不修改'
                  : watchedProtocol === 'ollama'
                    ? '本地模型可留空'
                    : 'sk-...'
              }
              autoComplete="new-password"
            />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={saveProviderMutation.isPending}
            style={{ marginTop: 8 }}
          >
            {providerModal.editing ? '保存' : '添加'}
          </Button>
        </Form>
      </Modal>

      {/* 模型 手动添加/编辑 弹窗 */}
      <Modal
        title={
          modelModal.editing
            ? `编辑模型 · ${modelModal.provider?.name ?? ''}`
            : `添加模型 · ${modelModal.provider?.name ?? ''}`
        }
        open={modelModal.open}
        onCancel={() =>
          setModelModal({ open: false, provider: null, editing: null })
        }
        footer={null}
        width={520}
        destroyOnHidden
      >
        <Form
          form={modelForm}
          layout="vertical"
          onFinish={(v) => saveModelMutation.mutate(v)}
        >
          <Form.Item
            name="name"
            label="模型名称（API 调用名）"
            rules={[{ required: true, message: '请输入模型名称' }]}
            extra={
              modelModal.editing
                ? '模型名称是同步去重键，不可修改'
                : '须与供应商处的模型标识一致，如 qwen2.5:14b-instruct'
            }
          >
            <Input
              disabled={Boolean(modelModal.editing)}
              placeholder="如 deepseek-chat / qwen2.5:14b-instruct"
            />
          </Form.Item>
          <Form.Item name="display_name" label="显示名称">
            <Input placeholder="留空则使用模型名称" />
          </Form.Item>
          <div className="form-grid-2">
            <Form.Item name="type" label="模型类型">
              <Select
                options={Object.entries(TYPE_META).map(([value, meta]) => ({
                  value: Number(value) as ModelType,
                  label: meta.label,
                }))}
              />
            </Form.Item>
            <Form.Item name="context_window" label="上下文长度（tokens）">
              <InputNumber
                min={0}
                step={1024}
                placeholder="未知留空"
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item name="max_output_tokens" label="最大输出（tokens）">
              <InputNumber
                min={0}
                step={256}
                placeholder="未知留空"
                style={{ width: '100%' }}
              />
            </Form.Item>
          </div>
          {modelModal.editing && (
            <div className="form-grid-2">
              <Form.Item
                name="input_per_1m"
                label="输入价（USD / 1M tokens）"
                extra="每 1M 输入 token 的美元单价；留空或 0 = 未定价"
              >
                <InputNumber
                  min={0}
                  step={0.01}
                  precision={6}
                  placeholder="如 0.14"
                  style={{ width: '100%' }}
                />
              </Form.Item>
              <Form.Item
                name="output_per_1m"
                label="输出价（USD / 1M tokens）"
                extra="每 1M 输出 token 的美元单价；只影响之后的新对话"
              >
                <InputNumber
                  min={0}
                  step={0.01}
                  precision={6}
                  placeholder="如 0.28"
                  style={{ width: '100%' }}
                />
              </Form.Item>
            </div>
          )}
          <Form.Item label="能力" extra="同步接口拿不到能力信息，按需手动开启">
            <div className="capability-grid">
              {CAPABILITY_ITEMS.map((item) => (
                <Form.Item key={item.key} name={item.key} noStyle>
                  <CapabilitySwitch label={item.label} />
                </Form.Item>
              ))}
            </div>
          </Form.Item>
          {modelModal.editing && modelModal.editing.parameters.length > 0 && (
            <Form.Item label="参数" extra="参数元数据，当前版本只读">
              <div className="model-param-grid">
                {modelModal.editing.parameters.map((p) => (
                  <div key={p.name} className="model-param-card">
                    <div className="model-param-card-head">
                      <span style={{ fontSize: 13, fontWeight: 500 }}>
                        {p.label || p.name}
                      </span>
                      <StatusTag tone={PARAM_TYPE_TONES[p.type] ?? 'neutral'}>
                        {p.type}
                      </StatusTag>
                    </div>
                    <div className="model-param-card-meta">
                      <Typography.Text
                        type="secondary"
                        style={{ fontSize: 12 }}
                      >
                        {describeParam(p)}
                      </Typography.Text>
                    </div>
                  </div>
                ))}
              </div>
            </Form.Item>
          )}
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={saveModelMutation.isPending}
            style={{ marginTop: 8 }}
          >
            {modelModal.editing ? '保存' : '添加'}
          </Button>
        </Form>
      </Modal>
    </div>
  );
}

export default ModelPage;
