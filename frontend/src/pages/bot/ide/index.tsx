import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Empty,
  Form,
  Input,
  Modal,
  Select,
  Spin,
  Splitter,
  Tag,
  Tooltip,
} from 'antd';
import {
  ArrowLeftOutlined,
  CloudUploadOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { botApi } from '@/service/bot';
import { ConfigHubPanel } from './components/ConfigHubPanel';
import { PersonaPanel } from './components/PersonaPanel';
import { DebugChat } from './components/DebugChat';
import type { BotConfig } from '@/service/types';
import './ide.css';

const EMOJI_OPTIONS = [
  '🤖',
  '🌤️',
  '📝',
  '🎯',
  '📚',
  '💼',
  '🎨',
  '🧠',
  '💬',
  '🌟',
  '🍳',
  '✈️',
].map((e) => ({ value: e, label: e }));

export function AgentIdePage() {
  const { botId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  // 路由参数就是后端 agent_id（雪花 ID 字符串），不要转 Number（会丢精度）
  const agentId = botId ?? '';

  const botQuery = useQuery({
    queryKey: ['bot', agentId],
    queryFn: () => botApi.detail(agentId),
    enabled: !!agentId,
    retry: false,
  });

  const [config, setConfig] = useState<BotConfig | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>(
    'idle',
  );
  const [settingsVisible, setSettingsVisible] = useState(false);

  // 切换智能体时用后端数据重置本地草稿（渲染期重置模式，避免 effect 级联渲染）
  const [syncedBotId, setSyncedBotId] = useState<string | null>(null);
  if (botQuery.data && botQuery.data.agent_id !== syncedBotId) {
    setSyncedBotId(botQuery.data.agent_id);
    setConfig(botQuery.data.config);
  }

  // 自动保存（800ms 防抖）：基线记录「哪个智能体 + 哪份内容」已保存，
  // 切换智能体后的第一个周期只重置基线，不触发保存
  const savedBaselineRef = useRef<{ botId?: string; config?: string }>({});
  useEffect(() => {
    if (!config || !agentId) return;
    const serialized = JSON.stringify(config);
    if (savedBaselineRef.current.botId !== agentId) {
      savedBaselineRef.current = { botId: agentId, config: serialized };
      setSaveState('idle');
      return;
    }
    if (savedBaselineRef.current.config === serialized) return;

    setSaveState('saving');
    const timer = setTimeout(() => {
      botApi
        .update({ agent_id: agentId, config })
        .then(() => {
          savedBaselineRef.current = { botId: agentId, config: serialized };
          setSaveState('saved');
        })
        .catch(() => setSaveState('idle'));
    }, 800);
    return () => clearTimeout(timer);
  }, [config, agentId]);

  const settingsMutation = useMutation({
    mutationFn: (values: {
      name: string;
      description: string;
      icon_uri: string;
    }) => botApi.update({ agent_id: agentId, ...values }),
    onSuccess: (bot) => {
      queryClient.setQueryData(['bot', agentId], bot);
      queryClient.invalidateQueries({ queryKey: ['bots'] });
      setSettingsVisible(false);
      message.success('已保存');
    },
    onError: (e) => message.error(e.message),
  });

  /** 发布历史：仅用于顶栏展示「已发布 vN」状态 */
  const publishHistoryQuery = useQuery({
    queryKey: ['agent-publish-history', agentId],
    queryFn: () => botApi.publishHistory(agentId),
    enabled: !!agentId,
  });
  const latestPublish = publishHistoryQuery.data?.[0];

  const publishMutation = useMutation({
    mutationFn: () => botApi.publish({ agent_id: agentId }),
    onSuccess: (info) => {
      queryClient.invalidateQueries({
        queryKey: ['agent-publish-history', agentId],
      });
      message.success(`已发布 ${info.version}`);
    },
    onError: (e) => message.error(e.message),
  });

  if (botQuery.isLoading) {
    return (
      <div className="page-loading">
        <Spin size="large" />
      </div>
    );
  }

  if (botQuery.isError || !botQuery.data || !config) {
    return (
      <div className="placeholder-wrap">
        <Empty description="智能体不存在，它可能已被删除">
          <Button type="primary" onClick={() => navigate('/bot')}>
            返回工作空间
          </Button>
        </Empty>
      </div>
    );
  }

  const bot = botQuery.data;
  const saveText =
    saveState === 'saving'
      ? '保存中…'
      : saveState === 'saved'
        ? '已自动保存'
        : '';

  return (
    <div className="ide-page">
      <div className="ide-topbar">
        <Link to="/bot" className="ide-topbar-back" title="返回工作空间">
          <ArrowLeftOutlined />
        </Link>
        <span className="ide-topbar-emoji">{bot.emoji}</span>
        <span className="ide-topbar-name">{bot.name}</span>
        <span className="ide-topbar-name">{bot.name}</span>
        {/* 已发布显示版本号，未发布显示草稿；版本号由后端生成 */}
        {latestPublish ? (
          <Tag color="success">已发布 {latestPublish.version}</Tag>
        ) : (
          <Tag color="warning">草稿</Tag>
        )}
        <span className="ide-save-state ide-topbar-save">{saveText}</span>
        <div className="ide-topbar-actions">
          <Tooltip title="把当前配置冻结为一个版本">
            <Button
              type="primary"
              icon={<CloudUploadOutlined />}
              loading={publishMutation.isPending}
              onClick={() => publishMutation.mutate()}
            >
              发布
            </Button>
          </Tooltip>
          <Button
            type="text"
            icon={<SettingOutlined />}
            onClick={() => setSettingsVisible(true)}
          >
            设置
          </Button>
        </div>
      </div>

      <div className="ide-body">
        <Splitter className="ide-splitter">
          {/* 板块一：配置中枢（技能/对话体验/记忆） */}
          <Splitter.Panel defaultSize={380} min={300} max={520}>
            <div className="ide-panel ide-panel-left">
              <div className="ide-panel-title">配置中枢</div>
              <ConfigHubPanel
                config={config}
                onChange={(patch) =>
                  setConfig((prev) => (prev ? { ...prev, ...patch } : prev))
                }
              />
            </div>
          </Splitter.Panel>

          {/* 板块二：人设与回复逻辑 */}
          <Splitter.Panel min={360}>
            <div className="ide-panel ide-panel-center">
              <div className="ide-panel-title">人设与回复逻辑</div>
              <PersonaPanel
                config={config}
                onChange={(patch) =>
                  setConfig((prev) => (prev ? { ...prev, ...patch } : prev))
                }
              />
            </div>
          </Splitter.Panel>

          {/* 板块三：预览与调试小助手 */}
          <Splitter.Panel defaultSize={420} min={340} collapsible>
            <div className="ide-panel ide-panel-right">
              {/* key 绑定 agent_id：切换智能体时重挂载，丢弃上一个 agent 的调试会话与消息 */}
              <DebugChat
                key={bot.agent_id}
                agentId={bot.agent_id}
                botName={bot.name}
                emoji={bot.emoji}
                config={config}
              />
            </div>
          </Splitter.Panel>
        </Splitter>
      </div>

      <Modal
        title="智能体设置"
        open={settingsVisible}
        onCancel={() => setSettingsVisible(false)}
        footer={null}
        destroyOnHidden
      >
        <Form
          layout="vertical"
          requiredMark={false}
          onFinish={(values) =>
            settingsMutation.mutate(
              values as { name: string; description: string; icon_uri: string },
            )
          }
          initialValues={{
            name: bot.name,
            description: bot.description,
            icon_uri: bot.emoji,
          }}
        >
          <Form.Item
            name="name"
            label="名称"
            rules={[{ required: true, message: '名称不能为空' }]}
          >
            <Input />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea rows={3} placeholder="一句话介绍它的用途" />
          </Form.Item>
          {/* 后端字段名为 icon_uri（当前存 emoji） */}
          <Form.Item name="icon_uri" label="头像">
            <Select options={EMOJI_OPTIONS} />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={settingsMutation.isPending}
          >
            保存
          </Button>
        </Form>
      </Modal>
    </div>
  );
}

export default AgentIdePage;
