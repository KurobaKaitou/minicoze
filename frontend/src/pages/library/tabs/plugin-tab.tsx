import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Drawer,
  Form,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Spin,
  Tag,
  Typography,
} from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { pluginApi } from '@/service/plugin';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';
import type { Plugin, PluginSource } from '@/service/types';

const SOURCE_LABEL: Record<PluginSource, string> = {
  openapi: 'OpenAPI 导入',
  curl: 'cURL 导入',
  manual: '手动创建',
};

export function PluginTab() {
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);
  const spaceId = space?.space_id ?? 1;

  const [createVisible, setCreateVisible] = useState(false);
  const [detail, setDetail] = useState<Plugin | null>(null);
  const { data: plugins = [], isLoading } = useQuery({
    queryKey: ['plugins', spaceId],
    queryFn: () => pluginApi.list(spaceId),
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
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => setCreateVisible(true)}
        >
          创建插件
        </Button>
      </div>

      {isLoading ? (
        <div className="page-loading">
          <Spin size="large" />
        </div>
      ) : plugins.length === 0 ? (
        <EmptyState description="还没有插件，从 OpenAPI/cURL 导入或手动创建">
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
              onClick={() => setDetail(p)}
            >
              <div className="bot-card-top">
                <div
                  className="bot-card-emoji"
                  style={{
                    background:
                      'linear-gradient(135deg, #ed8936 0%, #c05621 100%)',
                  }}
                >
                  🔌
                </div>
                <div className="bot-card-head">
                  <div className="bot-card-name">
                    <span className="bot-card-name-text">{p.name}</span>
                    <Tag>{SOURCE_LABEL[p.source]}</Tag>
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

      <PluginDetailDrawer plugin={detail} onClose={() => setDetail(null)} />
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
  spaceId: number;
  creating: boolean;
  onClose: () => void;
  onSubmit: (values: {
    space_id: number;
    name: string;
    description: string;
    source: PluginSource;
    spec: string;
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
            description: values.description ?? '',
            source,
            spec: values.spec ?? '',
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
              className="mc-code-input"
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
        <Button type="primary" htmlType="submit" block loading={creating}>
          {source === 'manual' ? '创建' : '解析并创建'}
        </Button>
      </Form>
    </Modal>
  );
}

function PluginDetailDrawer({
  plugin,
  onClose,
}: {
  plugin: Plugin | null;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [debugTool, setDebugTool] = useState<{
    id: number;
    name: string;
  } | null>(null);
  const [debugInput, setDebugInput] = useState('{}');
  const [debugResult, setDebugResult] = useState<string | null>(null);
  const [debugging, setDebugging] = useState(false);

  const runDebug = async () => {
    if (!debugTool) return;
    setDebugging(true);
    setDebugResult(null);
    try {
      const result = await pluginApi.debugTool({
        plugin_id: plugin?.plugin_id ?? 0,
        tool_id: debugTool.id,
        input: debugInput,
      });
      setDebugResult(JSON.stringify(result, null, 2));
    } catch (e) {
      message.error(e instanceof Error ? e.message : '调试失败');
    } finally {
      setDebugging(false);
    }
  };

  return (
    <Drawer
      title={plugin ? `${plugin.name} · 工具列表` : ''}
      placement="right"
      width={480}
      open={!!plugin}
      onClose={onClose}
      destroyOnHidden
    >
      {plugin?.tools.map((tool) => (
        <div key={tool.tool_id} className="tool-card">
          <div className="tool-card-head">
            <b>{tool.name}</b>
            <Button
              size="small"
              onClick={() => {
                setDebugTool({ id: tool.tool_id, name: tool.name });
                setDebugResult(null);
              }}
            >
              调试
            </Button>
          </div>
          <div className="tool-card-desc">{tool.description}</div>
          <Tag style={{ marginTop: 6 }}>{tool.params}</Tag>
        </div>
      ))}

      <Modal
        title={`调试 · ${debugTool?.name ?? ''}`}
        open={!!debugTool}
        onCancel={() => setDebugTool(null)}
        footer={null}
        destroyOnHidden
      >
        <Form layout="vertical">
          <Form.Item label="入参（JSON）">
            <Input.TextArea
              rows={4}
              className="mc-code-input"
              value={debugInput}
              onChange={(e) => setDebugInput(e.target.value)}
            />
          </Form.Item>
          <Button type="primary" block loading={debugging} onClick={runDebug}>
            运行
          </Button>
        </Form>
        {debugResult && (
          <pre className="testrun-final" style={{ marginTop: 12 }}>
            {debugResult}
          </pre>
        )}
      </Modal>
    </Drawer>
  );
}

export default PluginTab;
