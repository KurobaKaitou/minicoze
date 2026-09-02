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
  Tag,
} from 'antd';
import type { TableProps } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { modelApi } from '@/service/model';
import { formatTokens } from '@/utils/format';
import type { ModelDraft, ModelInfo, ModelProvider } from '@/service/types';

const PROVIDERS: Record<
  ModelProvider,
  { label: string; color: string; placeholder: string }
> = {
  openai: {
    label: 'OpenAI',
    color: 'green',
    placeholder: 'https://api.openai.com/v1',
  },
  volcengine: {
    label: '火山方舟',
    color: 'blue',
    placeholder: 'https://ark.cn-beijing.volces.com/api/v3',
  },
  ollama: {
    label: 'Ollama（本地）',
    color: 'purple',
    placeholder: 'http://127.0.0.1:11434',
  },
  custom: { label: '自定义', color: 'default', placeholder: 'https://...' },
};

const ABILITY_LABELS: Record<string, string> = {
  function_call: 'Function Call',
  multimodal: '多模态',
  reasoning: '推理',
};

interface FormValues extends ModelDraft {
  api_key?: string;
}

export function ModelPage() {
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const { data: models = [], isLoading } = useQuery({
    queryKey: ['models'],
    queryFn: modelApi.list,
  });

  const [editing, setEditing] = useState<ModelInfo | null>(null);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm<FormValues>();

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['models'] });

  const toggleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      modelApi.toggle(id, enabled),
    onSuccess: invalidate,
    onError: (e) => message.error(e.message),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => modelApi.remove(id),
    onSuccess: () => {
      invalidate();
      message.success('已删除');
    },
    onError: (e) => message.error(e.message),
  });

  const openEdit = (m: ModelInfo) => {
    setEditing(m);
    setCreating(true);
    form.setFieldsValue({ ...m, api_key: '' });
  };

  const openCreate = () => {
    setEditing(null);
    setCreating(true);
    form.setFieldsValue({
      provider: 'openai',
      context_tokens: 8192,
      max_output_tokens: 4096,
      temperature: 0.7,
      top_p: 0.9,
    });
  };

  const submit = async (values: FormValues) => {
    try {
      if (editing) {
        await modelApi.update({ ...values, model_id: editing.model_id });
        message.success('已保存');
      } else {
        await modelApi.create(values);
        message.success('模型已添加');
      }
      invalidate();
      setCreating(false);
      setEditing(null);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    }
  };

  const columns: TableProps<ModelInfo>['columns'] = [
    {
      title: '模型',
      dataIndex: 'name',
      render: (_, r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.name}</div>
          <span className="text-tertiary" style={{ fontSize: 12 }}>
            {r.model_id}
          </span>
        </div>
      ),
    },
    {
      title: '供应商',
      dataIndex: 'provider',
      width: 130,
      render: (p: ModelProvider) => (
        <Tag color={PROVIDERS[p]?.color ?? 'default'}>
          {PROVIDERS[p]?.label ?? p}
        </Tag>
      ),
    },
    {
      title: '上下文长度',
      dataIndex: 'context_tokens',
      width: 130,
      render: (v: number) => `${formatTokens(v)} tokens`,
    },
    {
      title: '最大输出',
      dataIndex: 'max_output_tokens',
      width: 110,
      render: (v: number) => `${formatTokens(v)} tokens`,
    },
    {
      title: '能力',
      dataIndex: 'abilities',
      width: 200,
      render: (abilities: string[]) =>
        abilities.length === 0 ? (
          <span className="text-tertiary">-</span>
        ) : (
          <Flex gap={4} wrap>
            {abilities.map((a) => (
              <Tag key={a}>{ABILITY_LABELS[a] ?? a}</Tag>
            ))}
          </Flex>
        ),
    },
    {
      title: '启用',
      dataIndex: 'enabled',
      width: 90,
      render: (_, r) => (
        <Switch
          checked={r.enabled}
          loading={toggleMutation.isPending}
          onChange={(v) =>
            toggleMutation.mutate({ id: r.model_id, enabled: v })
          }
        />
      ),
    },
    {
      title: '操作',
      width: 130,
      render: (_, r) => (
        <>
          <Button type="text" size="small" onClick={() => openEdit(r)}>
            编辑
          </Button>
          <Popconfirm
            title="删除模型"
            description="已挂载该模型的智能体将无法使用它，确定删除？"
            okText="删除"
            okButtonProps={{ danger: true }}
            onConfirm={() => removeMutation.mutate(r.model_id)}
          >
            <Button type="text" danger size="small" icon={<DeleteOutlined />} />
          </Popconfirm>
        </>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title="模型服务"
        subtitle="管理可用的模型接入（OpenAI / 火山方舟 / Ollama / 自定义），智能体只能选择「已启用」的模型"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            添加模型
          </Button>
        }
      />

      {isLoading ? (
        <div className="page-loading">
          <Spin size="large" />
        </div>
      ) : (
        <div className="table-card">
          <Table
            columns={columns}
            dataSource={models}
            rowKey="model_id"
            pagination={false}
            locale={{
              emptyText: <EmptyState description="还没有模型，先添加一个吧" />,
            }}
          />
        </div>
      )}

      <Modal
        title={editing ? '编辑模型' : '添加模型'}
        open={creating}
        onCancel={() => {
          setCreating(false);
          setEditing(null);
        }}
        footer={null}
        width={520}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" onFinish={submit}>
          <Form.Item
            name="name"
            label="模型名称"
            rules={[{ required: true, message: '请输入模型名称' }]}
          >
            <Input placeholder="如 gpt-4o / doubao-pro-32k / qwen2.5:7b" />
          </Form.Item>
          <Form.Item
            name="provider"
            label="供应商"
            rules={[{ required: true, message: '请选择供应商' }]}
          >
            <Select
              options={Object.entries(PROVIDERS).map(([value, meta]) => ({
                value,
                label: meta.label,
              }))}
            />
          </Form.Item>
          <Form.Item name="base_url" label="Base URL">
            <Input placeholder="https://..." />
          </Form.Item>
          <Form.Item name="api_key" label="API Key">
            <Input.Password
              placeholder={
                editing ? '留空则不修改' : 'sk-...（本地模型可留空）'
              }
              autoComplete="new-password"
            />
          </Form.Item>
          <div className="form-grid-2">
            <Form.Item name="context_tokens" label="上下文长度（tokens）">
              <InputNumber min={512} step={1024} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="max_output_tokens" label="最大输出（tokens）">
              <InputNumber min={256} step={256} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="temperature" label="默认温度">
              <InputNumber
                min={0}
                max={2}
                step={0.1}
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item name="top_p" label="默认 Top P">
              <InputNumber
                min={0}
                max={1}
                step={0.05}
                style={{ width: '100%' }}
              />
            </Form.Item>
          </div>
          <Button
            type="primary"
            htmlType="submit"
            block
            style={{ marginTop: 8 }}
          >
            {editing ? '保存' : '添加'}
          </Button>
        </Form>
      </Modal>
    </div>
  );
}

export default ModelPage;
