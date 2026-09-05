import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Checkbox,
  Drawer,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Select,
  Spin,
  Splitter,
  Tag,
} from 'antd';
import {
  ArrowLeftOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { botApi } from '@/service/bot';
import { ConfigHubPanel } from './components/ConfigHubPanel';
import { PersonaPanel } from './components/PersonaPanel';
import { DebugChat } from './components/DebugChat';
import type { BotConfig, BotPublishRecord } from '@/service/types';
import { formatTime } from '@/utils/format';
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

  const botQuery = useQuery({
    queryKey: ['bot', botId],
    queryFn: () => botApi.detail(Number(botId)),
    enabled: !!botId,
    retry: false,
  });

  const [config, setConfig] = useState<BotConfig | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>(
    'idle',
  );
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [publishModal, setPublishModal] = useState(false);
  const [historyVisible, setHistoryVisible] = useState(false);
  const [historyRecords, setHistoryRecords] = useState<BotPublishRecord[]>([]);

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
    mutationFn: (channels: string[]) =>
      botApi.publish({ bot_id: Number(botId), channels }),
    onSuccess: (bot) => {
      queryClient.setQueryData(['bot', botId], bot);
      queryClient.invalidateQueries({ queryKey: ['bots'] });
      setPublishModal(false);
      message.success('发布成功');
    },
    onError: (e) => message.error(e.message),
  });

  const historyMutation2 = useMutation({
    mutationFn: () => botApi.publishHistory(Number(botId)),
    onSuccess: (records) => {
      setHistoryRecords(records);
      setHistoryVisible(true);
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
    <div className="ide-page">
      <div className="ide-topbar">
        <Link to="/bot" className="ide-topbar-back" title="返回工作空间">
          <ArrowLeftOutlined />
        </Link>
        <span className="ide-topbar-emoji">{bot.emoji}</span>
        <span className="ide-topbar-name">{bot.name}</span>
        <Tag color={bot.status === 'published' ? 'success' : 'warning'}>
          {bot.status === 'published' ? '已发布' : '草稿'}
        </Tag>
        <span className="ide-save-state ide-topbar-save">{saveText}</span>
        <div className="ide-topbar-actions">
          <Button
            type="text"
            icon={<SettingOutlined />}
            onClick={() => setSettingsVisible(true)}
          >
            设置
          </Button>
          <Button onClick={() => historyMutation2.mutate()}>历史</Button>
          <Button
            type="primary"
            loading={publishMutation.isPending}
            onClick={() => setPublishModal(true)}
          >
            发布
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
              <DebugChat
                botId={bot.bot_id}
                botName={bot.name}
                emoji={bot.emoji}
                config={config}
              />
            </div>
          </Splitter.Panel>
        </Splitter>
      </div>

      <Modal
        title="发布智能体"
        open={publishModal}
        onCancel={() => setPublishModal(false)}
        footer={null}
        destroyOnHidden
      >
        <Form
          layout="vertical"
          onFinish={(v) => publishMutation.mutate(v.channels ?? ['API'])}
          initialValues={{ channels: ['API'] }}
        >
          <Form.Item name="channels" label="发布渠道">
            <Checkbox.Group
              options={[
                { value: 'API', label: 'API（OpenAPI 调用）' },
                { value: 'ChatSDK', label: 'Chat SDK（嵌入网页）' },
              ]}
            />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={publishMutation.isPending}
          >
            确认发布
          </Button>
        </Form>
      </Modal>

      <Drawer
        title="发布历史"
        placement="right"
        width={380}
        open={historyVisible}
        onClose={() => setHistoryVisible(false)}
        destroyOnHidden
      >
        {historyRecords.length === 0 ? (
          <Empty
            description="还没有发布记录"
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {historyRecords.map((r) => (
              <div
                key={r.record_id}
                style={{
                  border: '1px solid var(--mc-border)',
                  borderRadius: 4,
                  padding: '8px 12px',
                }}
              >
                <Flex justify="space-between">
                  <b>{r.version}</b>
                  <span
                    style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}
                  >
                    {formatTime(r.published_at)}
                  </span>
                </Flex>
                <div
                  style={{ fontSize: 12, color: 'var(--mc-text-secondary)' }}
                >
                  {r.operator} · {r.channels.join(' / ')}
                </div>
              </div>
            ))}
          </div>
        )}
      </Drawer>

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
