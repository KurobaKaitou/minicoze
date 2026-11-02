import { Fragment, useState } from 'react';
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
  Typography,
} from 'antd';
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  ExperimentOutlined,
  PlayCircleOutlined,
} from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { Fact, FactBar } from '@/components/FactBar';
import { PageHeader } from '@/components/PageHeader';
import { StatusTag } from '@/components/StatusTag';
import { pluginApi } from '@/service/plugin';
import { useSpaceStore } from '@/stores/space';
import type { Plugin, PluginTool, StatusTone, ToolParameter } from '@/service/types';
import './plugin.css';

/** method 色彩语义沿用行业惯例（Swagger 风格）：读中性、写蓝、改橙、删红 */
const METHOD_TONE: Record<string, StatusTone> = {
  get: 'neutral',
  post: 'blue',
  put: 'warning',
  delete: 'error',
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
            <Link to="/library" className="page-back" title="返回资源库">
              <ArrowLeftOutlined />
            </Link>
            {plugin.name}
          </>
        }
        subtitle={plugin.description || '暂无描述'}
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

      {/* 目录级信息进数据条：来源 / 工具数 / 鉴权 / 服务地址（可复制） */}
      <FactBar>
        <Fact label="来源" value={SOURCE_LABEL[plugin.source] ?? plugin.source} />
        <Fact label="工具" value={plugin.tools.length} />
        <Fact
          label="鉴权"
          value={
            plugin.auth.type === 'api_key'
              ? `API Key ${plugin.auth.key_masked ?? ''}`
              : '免鉴权'
          }
        />
        <Fact
          label="服务地址"
          value={plugin.base_url || '未解析到服务地址'}
          mono
        />
      </FactBar>

      {enabledTools.length === 0 ? (
        <EmptyState description="这个插件还没有可用的工具。重新导入 OpenAPI 文档，或手动创建工具。" />
      ) : (
        <div className="plugin-tool-list">
          {enabledTools.map((tool) => {
            const running = activeTool?.tool_id === tool.tool_id;
            return (
              <Fragment key={tool.tool_id}>
                <ToolCard
                  tool={tool}
                  active={running}
                  onRun={() => setActiveTool(running ? null : tool)}
                />
                {/* 试运行就地展开在这张卡下方：改参数和看结果同处一屏，还用满页宽 */}
                {running && (
                  <ToolRunner
                    plugin={plugin}
                    tool={tool}
                    onClose={() => setActiveTool(null)}
                  />
                )}
              </Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** 单个工具：先讲清「模型看到什么」，再给「线上怎么调」 */
function ToolCard({
  tool,
  active,
  onRun,
}: {
  tool: PluginTool;
  active: boolean;
  onRun: () => void;
}) {
  const params = tool.schema ?? [];
  /** 「参数详情」只影响这张卡自己，不需要页面级状态 */
  const [showParams, setShowParams] = useState(false);

  return (
    <div className={`plugin-tool${active ? ' plugin-tool-active' : ''}`}>
      <div className="plugin-tool-head">
        <span className="plugin-tool-name">{tool.name}</span>
        {tool.method && (
          <StatusTag tone={METHOD_TONE[tool.method.toLowerCase()] ?? 'neutral'}>
            {tool.method.toUpperCase()}
          </StatusTag>
        )}
        <div className="plugin-tool-actions">
          <Button
            size="small"
            type={active ? 'primary' : 'default'}
            icon={<ExperimentOutlined />}
            onClick={onRun}
          >
            {active ? '收起试运行' : '试运行'}
          </Button>
          <Button
            size="small"
            type="text"
            onClick={() => setShowParams((v) => !v)}
          >
            {showParams ? '收起参数' : '参数详情'}
          </Button>
        </div>
      </div>

      <div className="plugin-tool-desc">{tool.description || '暂无描述'}</div>

      {tool.sub_url && (
        <div className="plugin-tool-endpoint">
          <span>{tool.sub_url}</span>
        </div>
      )}

      {showParams && (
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
 * 就地展开在所属工具卡片的下方：既不用翻到页面底部找结果，
 * 也不必开抽屉把工具列表遮住 —— 「改参数」和「看结果」同处一屏。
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
  const endpoint = `${plugin.base_url ?? ''}${tool.sub_url ?? ''}`;

  return (
    <section className="plugin-runner">
      <div className="plugin-runner-head">
        <span className="plugin-runner-title">
          试运行
          <span className="plugin-tool-name">{tool.name}</span>
        </span>
        <Space>
          <Button size="small" onClick={onClose}>
            收起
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
      <div className="plugin-runner-body">
      {/* 服务地址是拼出来的，直接给可复制的完整 URL，省得对照两个片段拼 */}
      <div className="plugin-endpoint-line">
        {tool.method ? (
          <StatusTag tone={METHOD_TONE[tool.method.toLowerCase()] ?? 'neutral'}>
            {tool.method.toUpperCase()}
          </StatusTag>
        ) : null}
        <Typography.Text
          className="plugin-endpoint-url"
          copyable={{ text: endpoint, tooltips: ['复制完整地址', '已复制'] }}
        >
          {endpoint}
        </Typography.Text>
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
    </section>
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
