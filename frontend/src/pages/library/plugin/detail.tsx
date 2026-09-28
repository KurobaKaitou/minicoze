import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Empty,
  Input,
  Popconfirm,
  Space,
  Spin,
  Tag,
} from 'antd';
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  ExperimentOutlined,
  PlayCircleOutlined,
} from '@ant-design/icons';
import { PageHeader } from '@/components/PageHeader';
import { pluginApi } from '@/service/plugin';
import { useSpaceStore } from '@/stores/space';
import type { Plugin, PluginTool, ToolParameter } from '@/service/types';
import './plugin.css';

/** method 有色彩语义：读用中性、写用主色、删用错误色 */
const METHOD_TONE: Record<string, string> = {
  get: 'default',
  post: 'blue',
  put: 'orange',
  delete: 'red',
  patch: 'purple',
};

const SOURCE_LABEL: Record<string, string> = {
  openapi: 'OpenAPI 导入',
  curl: 'cURL 导入',
  manual: '手动创建',
};

export function PluginDetailPage() {
  const { pluginId } = useParams<{ pluginId: string }>();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const space = useSpaceStore((s) => s.currentSpace);
  // space_id 是雪花 ID，后端按字符串下发；当 number 接收会在 JSON.parse 时丢精度
  const spaceId = space ? String(space.space_id) : '';

  const [activeTool, setActiveTool] = useState<PluginTool | null>(null);

  const {
    data: plugin,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['plugin', pluginId],
    queryFn: () => pluginApi.detail(Number(pluginId)),
    enabled: !!pluginId,
    retry: false,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => pluginApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['plugins'] });
      message.success('插件已删除');
      navigate('/library');
    },
    onError: (e) => message.error(e.message),
  });

  if (isLoading) {
    return (
      <div className="page-loading">
        <Spin size="large" />
      </div>
    );
  }

  if (isError || !plugin) {
    return (
      <div className="placeholder-wrap">
        <Empty description="插件不存在或已被删除">
          <Link to="/library">
            <Button type="primary">返回资源库</Button>
          </Link>
        </Empty>
      </div>
    );
  }

  const enabledTools = plugin.tools.filter((t) => t.name);

  return (
    <div className="page">
      <PageHeader
        title={
          <>
            <Link to="/library" className="plugin-back">
              <ArrowLeftOutlined />
            </Link>
            {plugin.name}
          </>
        }
        extraTitle={
          <Tag style={{ marginLeft: 8 }}>{SOURCE_LABEL[plugin.source]}</Tag>
        }
        subtitle={
          <>
            {plugin.description || '暂无描述'} · {plugin.tools.length} 个工具 ·{' '}
            {plugin.base_url ? (
              <span className="plugin-base-url">{plugin.base_url}</span>
            ) : (
              '未解析到服务地址'
            )}
          </>
        }
        extra={
          <>
            <AuthEditor plugin={plugin} spaceId={spaceId} />
            <Popconfirm
              title="删除插件"
              description="该插件下所有工具将一并删除，确定？"
              okText="删除"
              okButtonProps={{ danger: true }}
              onConfirm={() => deleteMutation.mutate(plugin.plugin_id)}
            >
              <Button danger icon={<DeleteOutlined />}>
                删除
              </Button>
            </Popconfirm>
          </>
        }
      />

      {enabledTools.length === 0 ? (
        <Empty
          description="这个插件还没有可用的工具。重新导入 OpenAPI 文档，或手动添加工具。"
          style={{ padding: '72px 0' }}
        />
      ) : (
        <div className="plugin-tool-list">
          {enabledTools.map((tool) => (
            <ToolCard
              key={tool.tool_id}
              tool={tool}
              active={activeTool?.tool_id === tool.tool_id}
              onToggle={() =>
                setActiveTool((prev) =>
                  prev?.tool_id === tool.tool_id ? null : tool,
                )
              }
              onRun={() => setActiveTool(tool)}
            />
          ))}
        </div>
      )}

      {activeTool && plugin.base_url && (
        <ToolRunner
          plugin={plugin}
          tool={activeTool}
          onClose={() => setActiveTool(null)}
        />
      )}
    </div>
  );
}

/** 单个工具：先讲清「模型看到什么」，再给「线上怎么调」 */
function ToolCard({
  tool,
  active,
  onToggle,
  onRun,
}: {
  tool: PluginTool;
  active: boolean;
  onToggle: () => void;
  onRun: () => void;
}) {
  const params = tool.schema ?? [];

  return (
    <div className={`plugin-tool${active ? ' plugin-tool-active' : ''}`}>
      <div className="plugin-tool-head">
        <span className="plugin-tool-name">{tool.name}</span>
        {tool.method && (
          <Tag color={METHOD_TONE[tool.method.toLowerCase()] ?? 'default'}>
            {tool.method.toUpperCase()}
          </Tag>
        )}
        <div className="plugin-tool-actions">
          <Button size="small" icon={<ExperimentOutlined />} onClick={onRun}>
            试运行
          </Button>
          <Button size="small" type="text" onClick={onToggle}>
            {active ? '收起参数' : '参数详情'}
          </Button>
        </div>
      </div>

      <div className="plugin-tool-desc">{tool.description || '暂无描述'}</div>

      {tool.sub_url && (
        <div className="plugin-tool-endpoint">
          <span>{tool.sub_url}</span>
        </div>
      )}

      {active && (
        <div className="plugin-params">
          {params.length === 0 ? (
            <div className="plugin-run-empty">
              这个工具没有参数。模型可以直接调用。
            </div>
          ) : (
            <>
              <div className="plugin-param-row plugin-param-head">
                <span>参数</span>
                <span>类型</span>
                <span>位置</span>
                <span>说明</span>
              </div>
              {params.map((p) => (
                <div className="plugin-param-row" key={`${p.in}-${p.name}`}>
                  <span
                    className={`plugin-param-name${
                      p.required ? ' plugin-param-name-required' : ''
                    }`}
                  >
                    {p.name}
                  </span>
                  <span className="plugin-param-type">{p.type}</span>
                  <span className="plugin-param-in">{p.in}</span>
                  <span className="plugin-param-desc">{p.description}</span>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 试运行：按参数结构生成表单，把请求与响应并排回显。
 *
 * 只看响应无法判断是「参数拼错了」还是「服务端出错」，所以两侧都要给。
 */
function ToolRunner({
  plugin,
  tool,
  onClose,
}: {
  plugin: Plugin;
  tool: PluginTool;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const params = tool.schema ?? [];

  const [args, setArgs] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const p of params) init[p.name] = '';
    return init;
  });

  const runMutation = useMutation({
    mutationFn: () => {
      // 只提交填了值的参数：空字符串会被后端当成「传了空值」
      const payload: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(args)) {
        if (v.trim() === '') continue;
        payload[k] = castValue(v.trim(), params.find((p) => p.name === k));
      }
      return pluginApi.debugTool({
        plugin_id: plugin.plugin_id,
        tool_id: tool.tool_id,
        input: JSON.stringify(payload),
      });
    },
    onError: (e) => message.error(e.message),
  });

  const result = runMutation.data;

  return (
    <div style={{ marginTop: 24 }}>
        <div className="section-head" style={{ marginBottom: 12 }}>
          <span style={{ fontWeight: 600 }}>
            试运行 · {tool.name}
            <span className="plugin-base-url">
              {plugin.base_url}
              {tool.sub_url}
            </span>
          </span>
          <Space>
            <Button size="small" onClick={onClose}>
              关闭
            </Button>
            <Button
              size="small"
              type="primary"
              icon={<PlayCircleOutlined />}
              loading={runMutation.isPending}
              onClick={() => runMutation.mutate()}
            >
              发送请求
            </Button>
          </Space>
        </div>

        <div className="plugin-run-grid">
          <div className="plugin-run-block">
            <div className="plugin-run-block-head">请求参数</div>
            <div className="plugin-run-block-body">
              {params.length === 0 ? (
                <div className="plugin-run-empty">无参数，直接发送即可。</div>
              ) : (
                params.map((p) => (
                  <div className="plugin-arg-row" key={`${p.in}-${p.name}`}>
                    <span
                      className={`plugin-arg-label${
                        p.required ? ' plugin-arg-label-required' : ''
                      }`}
                      title={p.description}
                    >
                      {p.name}
                    </span>
                    <Input
                      size="small"
                      placeholder={placeholderFor(p)}
                      value={args[p.name] ?? ''}
                      onChange={(e) =>
                        setArgs((prev) => ({ ...prev, [p.name]: e.target.value }))
                      }
                    />
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="plugin-run-block">
            <div className="plugin-run-block-head">
              <span>响应</span>
              {result && (
                <span
                  className={`plugin-run-status${
                    result.error || result.status >= 400
                      ? ' plugin-run-status-bad'
                      : ' plugin-run-status-ok'
                  }`}
                  style={{ marginLeft: 'auto' }}
                >
                  {result.error ? '失败' : `HTTP ${result.status}`}
                </span>
              )}
              {result && (
                <span style={{ color: 'var(--mc-text-tertiary)' }}>
                  {result.cost_ms} ms
                </span>
              )}
            </div>
            <div className="plugin-run-block-body">
              {!result ? (
                <div className="plugin-run-empty">
                  填好参数后点「发送请求」，这里会显示真实响应。
                </div>
              ) : result.error ? (
                <pre className="plugin-run-code">{result.error}</pre>
              ) : (
                <pre className="plugin-run-code">{result.response}</pre>
              )}
            </div>
          </div>
        </div>

        {result?.request && (
          <div className="plugin-run-block" style={{ marginTop: 16 }}>
            <div className="plugin-run-block-head">实际发出的请求</div>
            <div className="plugin-run-block-body">
              <pre className="plugin-run-code">
                {result.request.method} {result.request.url}
                {result.request.body ? `\n\n${result.request.body}` : ''}
              </pre>
            </div>
          </div>
        )}
      </div>
  );
}

/** 按参数类型给出提示，让空表单也说得清该填什么 */
function placeholderFor(p: ToolParameter): string {
  if (p.description) return p.description;
  switch (p.type) {
    case 'integer':
    case 'number':
      return '数字';
    case 'boolean':
      return 'true / false';
    default:
      return '';
  }
}

/** 试运行输入统一是字符串，按声明类型还原，避免后端收到 "5" 当字符串 */
function castValue(raw: string, param?: ToolParameter): unknown {
  if (!param) return raw;
  switch (param.type) {
    case 'integer':
    case 'number': {
      const n = Number(raw);
      return Number.isNaN(n) ? raw : n;
    }
    case 'boolean':
      return raw === 'true' || raw === '1';
    default:
      return raw;
  }
}

/** 鉴权：就地编辑，保存后立即生效 */
function AuthEditor({ plugin, spaceId }: { plugin: Plugin; spaceId: string }) {
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const [editing, setEditing] = useState(false);
  const [apiKey, setApiKey] = useState('');

  const mutation = useMutation({
    mutationFn: pluginApi.updateAuth,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['plugin'] });
      queryClient.invalidateQueries({ queryKey: ['plugins', spaceId] });
      setEditing(false);
      setApiKey('');
      message.success('鉴权已更新');
    },
    onError: (e) => message.error(e.message),
  });

  if (!editing) {
    return (
      <Button
        onClick={() => setEditing(true)}
        title="配置调用该服务所需的鉴权"
      >
        {plugin.auth.type === 'api_key'
          ? `API Key ${plugin.auth.key_masked ?? ''}`
          : '免鉴权'}
      </Button>
    );
  }

  return (
    <Space.Compact>
      <Input.Password
        size="small"
        style={{ width: 200 }}
        placeholder="输入 API Key"
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
      />
      <Button
        size="small"
        type="primary"
        disabled={!apiKey.trim()}
        loading={mutation.isPending}
        onClick={() =>
          mutation.mutate({
            plugin_id: plugin.plugin_id,
            type: 'api_key',
            api_key: apiKey,
          })
        }
      >
        保存
      </Button>
      <Button size="small" onClick={() => setEditing(false)}>
        取消
      </Button>
    </Space.Compact>
  );
}

export default PluginDetailPage;
