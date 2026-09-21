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
  Tag,
  Typography,
} from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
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
  const spaceId = space?.space_id ?? 1;
  const [view, setView] = useState<'mine' | 'store'>('mine');

  const navigate = useNavigate();
  const [createVisible, setCreateVisible] = useState(false);
  const [aiVisible, setAiVisible] = useState(false);
  const { data: plugins = [], isLoading } = useQuery({
    queryKey: ['plugins', spaceId],
    queryFn: () => pluginApi.list(spaceId),
  });
  const storePlugins = plugins.filter((p) => p.is_official);
  const minePlugins = plugins.filter((p) => !p.is_official);
  const list = view === 'mine' ? minePlugins : storePlugins;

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
      message.success(
        `AI 已生成插件「${p.name}」，含 ${p.tools.length} 个工具`,
      );
    },
    onError: (e) => message.error(e.message),
  });

  const addStoreMutation = useMutation({
    mutationFn: pluginApi.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['plugins'] });
      setView('mine');
      message.success('已添加到我的插件');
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
          {view === 'mine'
            ? `我的插件 ${minePlugins.length} 个`
            : `插件商店 ${storePlugins.length} 个`}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <Segmented
            value={view}
            onChange={(v) => setView(v as 'mine' | 'store')}
            options={[
              { value: 'mine', label: '我的插件' },
              { value: 'store', label: '插件商店' },
            ]}
          />
          {view === 'mine' && (
            <>
              <Button onClick={() => setAiVisible(true)}>AI 帮我生成</Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => setCreateVisible(true)}
              >
                创建插件
              </Button>
            </>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="page-loading">
          <Spin size="large" />
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          description={
            view === 'mine'
              ? '还没有插件，从商店添加或自行创建'
              : '商店暂无插件'
          }
        >
          {view === 'mine' && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setCreateVisible(true)}
            >
              创建插件
            </Button>
          )}
        </EmptyState>
      ) : (
        <div className="bot-grid">
          {list.map((p) => (
            <div
              key={p.plugin_id}
              className="bot-card"
              onClick={() => navigate(`/plugin/${p.plugin_id}`)}
            >
              <div className="bot-card-top">
                <div
                  className="bot-card-emoji"
                  style={{
                    background: '#c05621',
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
                  {view === 'store' ? (
                    <Button
                      size="small"
                      type="primary"
                      onClick={() =>
                        addStoreMutation.mutate({
                          space_id: spaceId,
                          name: `${p.name}（副本）`,
                          description: p.description,
                          source: 'openapi',
                          spec: `"${p.name}"`,
                        })
                      }
                      loading={addStoreMutation.isPending}
                    >
                      添加
                    </Button>
                  ) : (
                    <Popconfirm
                      title="删除插件"
                      okText="删除"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => deleteMutation.mutate(p.plugin_id)}
                    >
                      <Button type="text" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  )}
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
