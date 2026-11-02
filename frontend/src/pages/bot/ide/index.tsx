import { useCallback, useEffect, useRef, useState } from 'react';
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
  Tooltip,
} from 'antd';
import {
  ArrowLeftOutlined,
  CloudUploadOutlined,
  NodeIndexOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { botApi } from '@/service/bot';
import { StatusTag } from '@/components/StatusTag';
import { ConfigHubPanel, ConfigRail } from './components/ConfigHubPanel';
import type { SectionKey } from './components/configSections';
import { PersonaPanel } from './components/PersonaPanel';
import { DebugChat } from './components/DebugChat';
import { TrajectoryPanel } from './trajectory/TrajectoryPanel';
import { useTrajectory } from './trajectory/useTrajectory';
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

/**
 * 智能体编排页。
 *
 * 版式（左→右）：人设与回复逻辑 | 配置中枢图标栏 | 对话 | 调用轨迹。
 *
 * 三个取舍：
 * 1. **人设是主**。它 flex 吃掉剩余宽度；其余区域固定宽。此前三栏等权，
 *    每栏都被压到读不下去 —— 拥挤的根因是没有主次，不是间距不够。
 * 2. **配置中枢折叠成图标栏**。点图标在人设区之上浮出面板，不改变其他区域的
 *    宽度。折叠才真的收回空间（而不是让四栏继续互相挤）。
 * 3. **对话与轨迹并排**。它们不是「同一块的两个 tab」：改人设时要同时看到
 *    「聊得怎样」和「执行了什么」。轨迹可单独关掉，给窄屏留余地。
 */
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

  /** 配置中枢：null = 收起（默认），否则展开到该分区 */
  const [configSection, setConfigSection] = useState<SectionKey | null>(null);
  /** 轨迹栏显隐：默认开，窄屏或专注编辑时可关 */
  const [trajOpen, setTrajOpen] = useState(true);
  /** 当前调试会话：对话与轨迹共用同一个真相 */
  const [conversationId, setConversationId] = useState<string | null>(null);

  const traj = useTrajectory();

  // 会话变化 → 轨迹栏拉取该会话的台账（服务端 run_record 是权威数据）
  useEffect(() => {
    void traj.load(conversationId);
    // traj.load 是 useCallback 稳定的，不需要进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // 浮层打开时按 Esc 关闭
  useEffect(() => {
    if (!configSection) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfigSection(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [configSection]);

  // 切换智能体时用后端数据重置本地草稿（渲染期重置模式，避免 effect 级联渲染）
  const [syncedBotId, setSyncedBotId] = useState<string | null>(null);
  if (botQuery.data && botQuery.data.agent_id !== syncedBotId) {
    setSyncedBotId(botQuery.data.agent_id);
    setConfig(botQuery.data.config);
  }

  // 自动保存（800ms 防抖）：基线记录「哪个智能体 + 哪份内容」已保存，
  // 切换智能体后的第一个周期只重置基线，不触发保存
  const savedBaselineRef = useRef<{ botId?: string; config?: string }>({});
  /** 自动保存代次：慢请求回包不能覆盖后发内容，也不能把基线写回旧值 */
  const saveSeqRef = useRef(0);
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
      const seq = ++saveSeqRef.current;
      botApi
        .update({ agent_id: agentId, config })
        .then(() => {
          // 已有更新的保存发出：让最新那次收尾，这里不碰基线也不改状态
          if (seq !== saveSeqRef.current) return;
          savedBaselineRef.current = { botId: agentId, config: serialized };
          setSaveState('saved');
        })
        .catch((e: unknown) => {
          if (seq !== saveSeqRef.current) return;
          setSaveState('idle');
          message.error(
            `自动保存失败：${e instanceof Error ? e.message : String(e)}`,
          );
        });
    }, 800);
    return () => clearTimeout(timer);
  }, [config, agentId, message]);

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

  // 会话 id 由对话栏上报；用 useCallback 稳定引用，避免触发对话栏的恢复 effect
  const handleConversationIdChange = useCallback((id: string | null) => {
    setConversationId(id);
  }, []);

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
        {/* 已发布显示版本号，未发布显示草稿；版本号由后端生成 */}
        {latestPublish ? (
          <StatusTag tone="success">已发布 {latestPublish.version}</StatusTag>
        ) : (
          <StatusTag tone="warning">草稿</StatusTag>
        )}
        <span className="ide-save-state">{saveText}</span>
        <div className="ide-topbar-actions">
          <Tooltip title={trajOpen ? '收起调用轨迹' : '展开调用轨迹'}>
            <Button
              type="text"
              className={trajOpen ? 'ide-topbar-toggle-active' : undefined}
              icon={<NodeIndexOutlined />}
              onClick={() => setTrajOpen((v) => !v)}
            >
              轨迹
            </Button>
          </Tooltip>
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
          <Tooltip title="智能体设置">
            <Button
              type="text"
              icon={<SettingOutlined />}
              onClick={() => setSettingsVisible(true)}
              aria-label="智能体设置"
            />
          </Tooltip>
        </div>
      </div>

      <div className="ide-body">
        {/* 主编辑区：人设与回复逻辑 + 模型参数 */}
        <div className="ide-main">
          <div className="ide-region-head">
            <span className="ide-region-title">人设与回复逻辑</span>
          </div>
          <PersonaPanel
            config={config}
            onChange={(patch) =>
              setConfig((prev) => (prev ? { ...prev, ...patch } : prev))
            }
          />

          {/* 配置中枢浮层：覆盖在主编辑区之上，不改变其他区域的宽度 */}
          {configSection && (
            <>
              <button
                type="button"
                className="config-overlay-veil"
                aria-label="关闭配置面板"
                onClick={() => setConfigSection(null)}
              />
              <div className="config-overlay">
                <ConfigHubPanel
                  config={config}
                  section={configSection}
                  onSectionChange={setConfigSection}
                  onChange={(patch) =>
                    setConfig((prev) => (prev ? { ...prev, ...patch } : prev))
                  }
                />
              </div>
            </>
          )}
        </div>

        {/* 配置中枢图标栏：常驻，带计数 */}
        <ConfigRail
          config={config}
          active={configSection}
          onSelect={setConfigSection}
        />

        {/* 观测区一：对话（紧挨轨迹） */}
        <div className="ide-dock ide-dock-chat">
          <div className="ide-region-head">
            <span className="ide-region-title">对话</span>
            <span className="ide-region-actions">
              <Tooltip title="每次测试都从当前草稿起会话，改完人设直接看效果">
                <StatusTag tone="info">草稿</StatusTag>
              </Tooltip>
            </span>
          </div>
          {/* key 绑定 agent_id：切换智能体时重挂载，丢弃上一个的会话与消息 */}
          <DebugChat
            key={bot.agent_id}
            agentId={bot.agent_id}
            botName={bot.name}
            emoji={bot.emoji}
            config={config}
            traj={traj}
            onConversationIdChange={handleConversationIdChange}
          />
        </div>

        {/*
          观测区二：调用轨迹（最右侧，与对话同屏对照）。
          标题由面板自身的工具栏承担 —— 一个区域只留一条 chrome bar。
        */}
        {trajOpen && (
          <div className="ide-dock ide-dock-traj">
            <TrajectoryPanel
              turns={traj.turns}
              loading={traj.loading}
              error={traj.error}
              embedded
            />
          </div>
        )}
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
