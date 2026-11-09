import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Spin,
  Typography,
} from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { StatusTag } from '@/components/StatusTag';
import { pluginApi } from '@/service/plugin';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';
import type { PluginSource } from '@/service/types';

const SOURCE_LABEL: Record<PluginSource, string> = {
  openapi: 'OpenAPI 导入',
  curl: 'cURL 导入',
  manual: '手动创建',
};

export function PluginTab() {
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);
  // space_id 是雪花 ID，后端按字符串下发。当 number 接收会在 JSON.parse 时丢精度，
  // 所以这里全程保持字符串，不要 Number() 转换
  const spaceId = space ? String(space.space_id) : '';

  const navigate = useNavigate();
  const [createVisible, setCreateVisible] = useState(false);
  const [aiVisible, setAiVisible] = useState(false);

  const { data: plugins = [], isLoading } = useQuery({
    queryKey: ['plugins', spaceId],
    queryFn: () => pluginApi.list(spaceId),
    enabled: !!spaceId,
  });

  const createMutation = useMutation({
    mutationFn: pluginApi.create,
    onSuccess: (p) => {
      queryClient.invalidateQueries({ queryKey: ['plugins'] });
      setCreateVisible(false);
      message.success(`插件已创建，解析出 ${p.tools.length} 个工具`);
    },
    onError: (e) => message.error(e.message),
  });

  const aiMutation = useMutation({
    mutationFn: pluginApi.aiGenerate,
    onSuccess: (p) => {
      queryClient.invalidateQueries({ queryKey: ['plugins'] });
      setAiVisible(false);
      message.success(`AI 已生成插件「${p.name}」，含 ${p.tools.length} 个工具`);
    },
    onError: (e) => message.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => pluginApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['plugins'] });
      message.success('已删除');
    },
    onError: (e) => message.error(e.message),
  });

  return (
    <>
      <div className="page-header" style={{ marginBottom: 16 }}>
        <span className="page-subtitle" style={{ marginTop: 0 }}>
          共 {plugins.length} 个插件
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={() => setAiVisible(true)}>AI 帮我生成</Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateVisible(true)}
          >
            创建插件
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="page-loading">
          <Spin size="large" />
        </div>
      ) : plugins.length === 0 ? (
        <EmptyState description="还没有插件，点右上角创建">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateVisible(true)}
          >
            创建插件
          </Button>
        </EmptyState>
      ) : (
        <div className="bot-grid">
          {plugins.map((p) => (
            <div
              key={p.plugin_id}
              className="bot-card"
              onClick={() => navigate(`/plugin/${p.plugin_id}`)}
            >
              <div className="bot-card-top">
                <div
                  className="bot-card-emoji"
                  style={{
                    background: 'var(--mc-teal-bg)',
                  }}
                >
                  🔌
                </div>
                <div className="bot-card-head">
                  <div className="bot-card-name">
                    <span className="bot-card-name-text" title={p.name}>
                      {p.name}
                    </span>
                    <StatusTag tone="neutral">{SOURCE_LABEL[p.source]}</StatusTag>
                  </div>
                  <div className="bot-card-time">
                    更新于 {formatTime(p.updated_at)}
                  </div>
                </div>
              </div>
              <div className="bot-card-desc">{p.description || '暂无描述'}</div>
              <div
                className="bot-card-foot"
                onClick={(e) => e.stopPropagation()}
              >
                <span>{p.tools.length} 个工具</span>
                <div className="bot-card-actions">
                  <Popconfirm
                    title="删除插件"
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => deleteMutation.mutate(p.plugin_id)}
                  >
                    <Button type="text" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <CreatePluginModal
        open={createVisible}
        spaceId={spaceId}
        creating={createMutation.isPending}
        onClose={() => setCreateVisible(false)}
        onSubmit={(values) => createMutation.mutate(values)}
      />

      <Modal
        title="AI 帮我生成插件"
        open={aiVisible}
        onCancel={() => setAiVisible(false)}
        footer={null}
        destroyOnHidden
      >
        <Form
          layout="vertical"
          onFinish={(v) =>
            aiMutation.mutate({ space_id: spaceId, description: v.description })
          }
        >
          <Form.Item
            name="description"
            label="描述你想要的插件功能"
            rules={[{ required: true, message: '请输入描述' }]}
          >
            <Input.TextArea
              rows={4}
              placeholder="例如：查询股票行情，输入股票代码返回当前价格与涨跌幅"
            />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={aiMutation.isPending}
          >
            生成
          </Button>
        </Form>
      </Modal>
    </>
  );
}

function CreatePluginModal({
  open,
  spaceId,
  creating,
  onClose,
  onSubmit,
}: {
  open: boolean;
  spaceId: string;
  creating: boolean;
  onClose: () => void;
  onSubmit: (values: {
    space_id: string;
    name: string;
    description?: string;
    source: PluginSource;
    spec?: string;
  }) => void;
}) {
  const [source, setSource] = useState<PluginSource>('openapi');
  const [form] = Form.useForm();

  return (
    <Modal
      title="创建插件"
      open={open}
      onCancel={() => {
        onClose();
        form.resetFields();
      }}
      footer={null}
      destroyOnHidden
      width={560}
    >
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) =>
          onSubmit({
            space_id: spaceId,
            name: values.name,
            description: values.description || undefined,
            source,
            // manual 模式没有 spec 输入框：不传该字段，而不是传空串
            // （后端只在 spec 非空时才走解析，传空串会让「空壳插件」的语义变模糊）
            spec: source === 'manual' ? undefined : values.spec,
          })
        }
      >
        <Form.Item label="创建方式">
          <Segmented
            value={source}
            onChange={(v) => setSource(v as PluginSource)}
            options={[
              { value: 'openapi', label: 'OpenAPI/JSON 导入' },
              { value: 'curl', label: 'cURL 导入' },
              { value: 'manual', label: '手动创建' },
            ]}
          />
        </Form.Item>
        <Form.Item
          name="name"
          label="名称"
          rules={[{ required: true, message: '请输入名称' }]}
        >
          <Input placeholder="如：股票查询" />
        </Form.Item>
        <Form.Item name="description" label="描述">
          <Input placeholder="一句话介绍" />
        </Form.Item>
        {source !== 'manual' ? (
          <Form.Item
            name="spec"
            label={
              source === 'openapi'
                ? 'OpenAPI / JSON Schema（粘贴 JSON）'
                : 'cURL 命令'
            }
            rules={[{ required: true, message: '请粘贴导入内容' }]}
          >
            <Input.TextArea
              rows={6}
              // 用本页 plugin.css 里的等宽样式；mc-code-input 定义在 editor.css，
              // 只随工作流页加载，直达插件页时不生效
              className="plugin-code-input"
              placeholder={
                source === 'openapi'
                  ? '{"openapi":"3.0.0","paths":{"/stock":{"get":{...}}}}'
                  : "curl 'https://api.example.com/stock?code=600519'"
              }
            />
          </Form.Item>
        ) : (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            手动创建将生成一个空白工具，可在详情中查看。
          </Typography.Text>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <Button type="primary" htmlType="submit" block loading={creating}>
            {source === 'manual' ? '创建' : '解析并创建'}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
export default PluginTab;
