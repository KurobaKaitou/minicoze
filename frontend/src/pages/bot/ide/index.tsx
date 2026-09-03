import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Select,
  Spin,
  Tag,
  Tooltip,
} from 'antd';
import {
  ArrowLeftOutlined,
  CommentOutlined,
  EditOutlined,
  SettingOutlined,
  ThunderboltOutlined,
  DatabaseOutlined,
} from '@ant-design/icons';
import { botApi } from '@/service/bot';
import { OrchestrateTab } from './components/OrchestrateTab';
import { SkillTab } from './components/SkillTab';
import { ExperienceTab } from './components/ExperienceTab';
import { MemoryTab } from './components/MemoryTab';
import { DebugChat } from './components/DebugChat';
import type { BotConfig } from '@/service/types';

type RailTab = 'orchestrate' | 'skills' | 'experience' | 'memory';

const RAIL_TABS: { key: RailTab; label: string; icon: typeof EditOutlined }[] =
  [
    { key: 'orchestrate', label: '编排', icon: EditOutlined },
    { key: 'skills', label: '技能', icon: ThunderboltOutlined },
    { key: 'experience', label: '对话体验', icon: CommentOutlined },
    { key: 'memory', label: '记忆', icon: DatabaseOutlined },
  ];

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

  const botQuery = useQuery({
    queryKey: ['bot', botId],
    queryFn: () => botApi.detail(Number(botId)),
    enabled: !!botId,
    retry: false,
  });

  const [tab, setTab] = useState<RailTab>('orchestrate');
  const [config, setConfig] = useState<BotConfig | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>(
    'idle',
  );
  const [settingsVisible, setSettingsVisible] = useState(false);

  // 切换智能体时用后端数据重置本地草稿（渲染期重置模式，避免 effect 级联渲染）
  const [syncedBotId, setSyncedBotId] = useState<number | null>(null);
  if (botQuery.data && botQuery.data.bot_id !== syncedBotId) {
    setSyncedBotId(botQuery.data.bot_id);
    setConfig(botQuery.data.config);
  }

  // 自动保存（800ms 防抖）：基线记录「哪个智能体 + 哪份内容」已保存，
  // 切换智能体后的第一个周期只重置基线，不触发保存
  const savedBaselineRef = useRef<{ botId?: string; config?: string }>({});
  useEffect(() => {
    if (!config || !botId) return;
    const serialized = JSON.stringify(config);
    if (savedBaselineRef.current.botId !== botId) {
      savedBaselineRef.current = { botId, config: serialized };
      setSaveState('idle');
      return;
    }
    if (savedBaselineRef.current.config === serialized) return;

    setSaveState('saving');
    const timer = setTimeout(() => {
      botApi
        .update({ bot_id: Number(botId), config })
        .then(() => {
          savedBaselineRef.current = { botId, config: serialized };
          setSaveState('saved');
        })
        .catch(() => setSaveState('idle'));
    }, 800);
    return () => clearTimeout(timer);
  }, [config, botId]);

  const publishMutation = useMutation({
    mutationFn: () => botApi.publish(Number(botId)),
    onSuccess: (bot) => {
      queryClient.setQueryData(['bot', botId], bot);
      queryClient.invalidateQueries({ queryKey: ['bots'] });
      message.success('发布成功，可通过 API 调用');
    },
    onError: (e) => message.error(e.message),
  });

  const settingsMutation = useMutation({
    mutationFn: (values: {
      name: string;
      description: string;
      emoji: string;
    }) => botApi.update({ bot_id: Number(botId!), ...values }),
    onSuccess: (bot) => {
      queryClient.setQueryData(['bot', botId], bot);
      queryClient.invalidateQueries({ queryKey: ['bots'] });
      setSettingsVisible(false);
      message.success('已保存');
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
    <div className="ide-shell">
      {/* 左侧图标栏 */}
      <div className="ide-rail">
        <Link to="/bot" className="ide-rail-item" title="返回工作空间">
          <ArrowLeftOutlined />
        </Link>
        {RAIL_TABS.map(({ key, label, icon: Icon }) => (
          <div
            key={key}
            className={`ide-rail-item${tab === key ? ' active' : ''}`}
            onClick={() => setTab(key)}
          >
            <Icon />
            <span>{label}</span>
          </div>
        ))}

      </div>

      {/* 中间编排面板 */}
      <div className="ide-center">
        <div className="ide-header">
          <div className="ide-header-title">
            <span className="ide-header-emoji">{bot.emoji}</span>
            <span className="ide-header-name">{bot.name}</span>
            <Tag color={bot.status === 'published' ? 'success' : 'warning'}>
              {bot.status === 'published' ? '已发布' : '草稿'}
            </Tag>
          </div>
          <Flex align="center" gap={12} style={{ marginLeft: 'auto' }}>
            <span className="ide-save-state">{saveText}</span>
            <Button
              type="text"
              icon={<SettingOutlined />}
              onClick={() => setSettingsVisible(true)}
            >
              设置
            </Button>
            <Button
              type="primary"
              loading={publishMutation.isPending}
              onClick={() => publishMutation.mutate()}
            >
              发布
            </Button>
          </Flex>
        </div>

        <div className="ide-panel">
          {tab === 'orchestrate' && (
            <OrchestrateTab
              config={config}
              onChange={(patch) =>
                setConfig((prev) => (prev ? { ...prev, ...patch } : prev))
              }
            />
          )}
          {tab === 'skills' && (
            <SkillTab
              config={config}
              onChange={(patch) =>
                setConfig((prev) => (prev ? { ...prev, ...patch } : prev))
              }
            />
          )}
          {tab === 'experience' && (
            <ExperienceTab
              config={config}
              onChange={(patch) =>
                setConfig((prev) => (prev ? { ...prev, ...patch } : prev))
              }
            />
          )}
          {tab === 'memory' && (
            <MemoryTab
              config={config}
              onChange={(patch) =>
                setConfig((prev) => (prev ? { ...prev, ...patch } : prev))
              }
            />
          )}
        </div>
      </div>

      {/* 右侧调试聊天 */}
      <DebugChat
        botId={bot.bot_id}
        botName={bot.name}
        emoji={bot.emoji}
        config={config}
      />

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
              values as { name: string; description: string; emoji: string },
            )
          }
          initialValues={{
            name: bot.name,
            description: bot.description,
            emoji: bot.emoji,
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
          <Form.Item name="emoji" label="头像">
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
