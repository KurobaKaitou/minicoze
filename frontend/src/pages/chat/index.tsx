import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { App } from 'antd';
import { Bubble, Think, Welcome } from '@ant-design/x';
import { CheckCircleOutlined, NodeIndexOutlined } from '@ant-design/icons';
import { modelApi } from '@/service/model';
import { streamConversationChat } from '@/service/conversation';
import { SSE_EVENTS, appendDelta } from '@/service/chat';
import { genId } from '@/utils/format';
import { MarkdownMessage } from '@/pages/bot/ide/components/MarkdownMessage';
import { Composer } from './components/Composer';
import { ConversationList } from './components/ConversationList';
import { useChatComposer } from './components/useChatComposer';
import { TrajectoryPanel } from './trajectory/TrajectoryPanel';
import { useTrajectory } from './trajectory/useTrajectory';
import './chat.css';

interface VerboseStep {
  nodeId: string;
  title: string;
  workflow: string;
  status: 'running' | 'succeeded';
}

/**
 * 对话页：多会话管理 + 流式对话 + 调用轨迹。
 *
 * 两个视图并列（对齐 deepseek-harness 的 conversation.view 环）：
 *   - 对话：消息流 + composer（模型选择与上下文用量都收在输入卡片内）
 *   - 轨迹：按轮次组织的调用台账 + 时间概览 + 事件检查器
 */
export function ChatPage() {
  const { message } = App.useApp();

  const { data: allModels = [] } = useQuery({
    queryKey: ['models'],
    queryFn: () => modelApi.list(),
  });
  // 会话只对启用状态的模型开放
  const models = useMemo(
    () => allModels.filter((m) => m.status === 1),
    [allModels],
  );

  const onError = useCallback((msg: string) => message.warning(msg), [message]);
  const chat = useChatComposer({ models, onError });
  const {
    convs,
    conv,
    setConv,
    createConv,
    removeConv,
    switchModel,
    clearHistory,
    renameConv,
    messages,
    setMessages,
    input,
    setInput,
    streaming,
    setStreaming,
    activeModel,
    usage,
  } = chat;

  const [verboseSteps, setVerboseSteps] = useState<VerboseStep[]>([]);
  const bodyRef = useRef<HTMLDivElement>(null);

  /** 视图切换：对话 / 轨迹（对齐 harness 的 conversation.view 环） */
  const [view, setView] = useState<'chat' | 'trajectory'>('chat');
  const traj = useTrajectory();
  const { load: loadTrajectory, refresh: refreshTrajectory } = traj;
  const conversationId = conv?.conversation_id ?? null;

  // 会话变化 → 拉取该会话的服务端轨迹台账（权威数据，跨刷新保留）
  useEffect(() => {
    void loadTrajectory(conversationId);
  }, [conversationId, loadTrajectory]);

  // 消息变化滚动到底部
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, verboseSteps]);

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || streaming) return;

    // 首条消息时自动创建会话（模型取 composer 当前选择）
    const target = conv ?? (await createConv());
    if (!target) return;
    setInput('');

    const asstId = genId();
    setMessages((prev) => [
      ...prev,
      {
        id: genId(),
        role: 'user',
        type: 'answer',
        content,
        status: 'completed',
      },
      {
        id: asstId,
        role: 'assistant',
        type: 'answer',
        content: '',
        status: 'streaming',
      },
    ]);
    setVerboseSteps([]);
    setStreaming(true);

    // ── 轨迹打点：开启本轮，写入请求行 / 上下文 / 用户输入 ──
    // 上下文口径与 composer 的用量估算一致（本轮请求携带的历史，不含刚发出的这条）
    const turnNumber = traj.beginTurn({
      content,
      model: activeModel,
      usage,
      historyCount: usage.messageCount,
    });
    let reasoningId: string | null = null;
    let assistantId: string | null = null;
    let firstTokenSeen = false;
    /** 流式累加缓冲：轨迹记录需要全文，不能只依赖 setState 的回调时序 */
    let reasoningText = '';
    let assistantText = '';
    /** 工具记录的开始时刻（用于收口时计算耗时） */
    const toolStartedAtRef = new Map<string, number>();
    /** 整轮是否失败（用于统一收口轨迹记录状态） */
    let failed = false;
    /** 后端 run_id：流中途由 message.completed / reasoning.completed 事件带回 */
    let liveRunId: string | undefined;

    try {
      await streamConversationChat(
        { conversation_id: target.conversation_id, content },
        (event, data) => {
          const d = data as {
            content?: string;
            reasoning?: string;
            node_id?: string;
            title?: string;
            workflow?: string;
            /** 后端 run_record 主键：message.completed / reasoning.completed 带回 */
            run_id?: string;
            /** 失败原因：conversation.chat.failed 带回 */
            msg?: string;
          };
          if (event === SSE_EVENTS.MESSAGE_DELTA && d.content) {
            // 首个正文 token → 记录 TTFT（只记一次）
            if (!firstTokenSeen) {
              firstTokenSeen = true;
              traj.markFirstToken(turnNumber);
            }
            setMessages((prev) => appendDelta(prev, asstId, d.content ?? ''));
            assistantText += d.content;
            if (assistantId === null) {
              assistantId = traj.openRecord(
                turnNumber,
                'assistant',
                '正在生成回复…',
              );
            }
            traj.updateRecord(turnNumber, assistantId, assistantText);
          } else if (event === SSE_EVENTS.REASONING_DELTA && d.content) {
            if (!firstTokenSeen) {
              firstTokenSeen = true;
              traj.markFirstToken(turnNumber);
            }
            reasoningText += d.content;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstId
                  ? { ...m, reasoning: (m.reasoning ?? '') + (d.content ?? '') }
                  : m,
              ),
            );
            if (reasoningId === null) {
              reasoningId = traj.openRecord(
                turnNumber,
                'reasoning',
                '正在思考…',
              );
            }
            traj.updateRecord(turnNumber, reasoningId, reasoningText);
          } else if (
            event === SSE_EVENTS.REASONING_COMPLETED &&
            d.reasoning != null
          ) {
            reasoningText = d.reasoning;
            if (d.run_id) liveRunId = d.run_id;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstId ? { ...m, reasoning: d.reasoning } : m,
              ),
            );
            if (reasoningId === null) {
              reasoningId = traj.openRecord(turnNumber, 'reasoning', '思考');
            }
            traj.updateRecord(turnNumber, reasoningId, reasoningText);
            traj.closeRecord(turnNumber, reasoningId);
          } else if (event === 'workflow.node.started') {
            setVerboseSteps((prev) => [
              ...prev.filter((s) => s.nodeId !== d.node_id),
              {
                nodeId: d.node_id ?? '',
                title: d.title ?? '',
                workflow: d.workflow ?? '',
                status: 'running',
              },
            ]);
            // 工作流节点作为「工具」记录进入台账
            const toolId = `t${turnNumber}-tool-${d.node_id ?? 'node'}`;
            toolStartedAtRef.set(toolId, Date.now());
            traj.addRecord(turnNumber, {
              id: toolId,
              kind: 'tool',
              summary: `${d.workflow ? `${d.workflow} · ` : ''}${d.title ?? d.node_id ?? '节点'} 开始执行`,
              endedAt: null,
              status: 'running',
              tabs: [
                {
                  key: 'payload',
                  label: '参数',
                  language: 'json',
                  content: JSON.stringify(
                    { node_id: d.node_id, title: d.title, workflow: d.workflow },
                    null,
                    2,
                  ),
                },
              ],
            });
          } else if (event === 'workflow.node.succeeded') {
            setVerboseSteps((prev) =>
              prev.map((s) =>
                s.nodeId === d.node_id ? { ...s, status: 'succeeded' } : s,
              ),
            );
            const toolId = `t${turnNumber}-tool-${d.node_id ?? 'node'}`;
            traj.closeRecord(turnNumber, toolId);
            traj.updateRecord(
              turnNumber,
              toolId,
              `${d.title ?? d.node_id ?? '节点'} 执行完成`,
            );
          } else if (event === SSE_EVENTS.MESSAGE_COMPLETED) {
            assistantText = d.content ?? assistantText;
            if (d.run_id) liveRunId = d.run_id;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstId
                  ? {
                      ...m,
                      content: d.content ?? m.content,
                      status: 'completed',
                    }
                  : m,
              ),
            );
            if (assistantId === null) {
              assistantId = traj.openRecord(
                turnNumber,
                'assistant',
                assistantText,
              );
            }
            traj.updateRecord(turnNumber, assistantId, assistantText);
          } else if (event === SSE_EVENTS.CHAT_FAILED) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstId
                  ? { ...m, status: 'failed', error: d.msg ?? '' }
                  : m,
              ),
            );
            traj.addRecord(turnNumber, {
              id: `t${turnNumber}-error`,
              kind: 'error',
              summary: '对话失败',
              status: 'error',
              tabs: [
                {
                  key: 'error',
                  label: '错误',
                  content: String(d.content ?? '服务端返回失败事件'),
                },
              ],
            });
          }
        },
      );
      setMessages((prev) =>
        prev.map((m) =>
          m.id === asstId && m.status === 'streaming'
            ? { ...m, status: 'completed' }
            : m,
        ),
      );
      // 首条消息后用内容更新会话名称（本地乐观更新，不整表刷新）
      if (target.name === '新对话') {
        renameConv(target.conversation_id, content.slice(0, 20));
      }
    } catch (e) {
      setMessages((prev) =>
        prev.map((m) => (m.id === asstId ? { ...m, status: 'failed' } : m)),
      );
      failed = true;
      message.error(e instanceof Error ? e.message : '对话失败');
    } finally {
      setStreaming(false);

      // ── 轨迹收口：关掉仍打开的记录，再结算整轮请求 ──
      // 思考先于正文结束，但若流中断未收到 reasoning_completed 也要收口
      if (reasoningId !== null) traj.closeRecord(turnNumber, reasoningId);
      if (assistantId !== null) {
        traj.closeRecord(turnNumber, assistantId, {
          status: failed ? 'error' : 'complete',
        });
      }
      // 未收到 succeeded 的工作流节点标记为结束（不虚构结果）
      for (const toolId of toolStartedAtRef.keys()) {
        traj.closeRecord(turnNumber, toolId, {
          status: failed ? 'error' : 'complete',
        });
      }
      traj.endTurn(turnNumber, {
        status: failed ? 'error' : 'complete',
        runId: liveRunId,
      });
      // 流已结束：后端在此之前已把本轮 run 落库（StepRunRecordCompleted 先于
      // chat.completed 下发），重拉一次让服务端数据接管这一轮。
      void refreshTrajectory();
    }
  };

  const handleClear = async () => {
    const cleared = await clearHistory();
    // 清空失败已在 composer 内提示，轨迹保持原样
    if (!cleared) return;
    setVerboseSteps([]);
    // 会话已进入新 section：丢掉本地打点，再重拉一次服务端台账，
    // 让轨迹与对话页同口径（轮次从第 1 轮重新计数）。
    traj.reset();
    await loadTrajectory(conversationId);
    message.success('上下文已清空');
  };

  const handleCreate = async () => {
    const created = await createConv();
    if (created) {
      setMessages([]);
      traj.reset();
    }
  };

  const handleSelect = (c: (typeof convs)[number]) => {
    if (c.conversation_id === conv?.conversation_id) return;
    setConv(c);
    setVerboseSteps([]);
    // 先清掉上一会话的本地打点，服务端台账由 useEffect 按新会话 id 重新拉取
    traj.reset();
  };

  /** 组装消息列表项（Bubble.List.items） */
  const items = useMemo(() => {
    const list: { key: string; role: string; content: React.ReactNode }[] = [];
    for (const m of messages) {
      if (m.role === 'user') {
        list.push({ key: m.id, role: 'user', content: m.content });
        continue;
      }
      const streamingNow = m.status === 'streaming';
      const hasVerbose = showVerboseIfAny(streamingNow, verboseSteps);
      list.push({
        key: m.id,
        role: 'assistant',
        content: (
          <div className="chat-assistant-content">
            {hasVerbose && (
              <Think
                loading={verboseSteps.some((s) => s.status === 'running')}
                title={`工作流执行过程 · ${verboseSteps[0]?.workflow ?? ''}`}
                defaultExpanded
              >
                <div className="verbose-steps">
                  {verboseSteps.map((s) => (
                    <div key={s.nodeId} className="verbose-step">
                      {s.status === 'succeeded' ? (
                        <CheckCircleOutlined
                          style={{ color: 'var(--mc-primary)' }}
                        />
                      ) : (
                        <span className="verbose-step-dot" />
                      )}
                      <span>{s.title}</span>
                    </div>
                  ))}
                </div>
              </Think>
            )}
            {m.reasoning ? (
              <Think title="思考过程" defaultExpanded={false}>
                <MarkdownMessage content={m.reasoning} />
              </Think>
            ) : null}
            {m.content ? (
              <MarkdownMessage content={m.content} />
            ) : streamingNow ? (
              <span className="text-tertiary">思考中…</span>
            ) : m.status === 'failed' ? (
              <span className="text-danger">
                {m.error || '回复失败，请重试'}
              </span>
            ) : null}
          </div>
        ),
      });
    }
    return list;
  }, [messages, verboseSteps]);

  const empty = messages.length === 0;

  return (
    <div className="chat-page">
      <ConversationList
        conversations={convs}
        currentId={conv?.conversation_id}
        onSelect={handleSelect}
        onCreate={handleCreate}
        onRemove={removeConv}
      />

      <div className="chat-main">
        <div className="chat-main-header">
          <span className="chat-main-title">{conv?.name ?? '新对话'}</span>
          {activeModel && (
            <span className="chat-main-subtitle">
              {activeModel.display_name || activeModel.name}
            </span>
          )}
          <span className="chat-main-spacer" />
          {/* 视图切换（对齐 harness 的 conversation.view 环） */}
          <div className="chat-view-tabs" role="tablist" aria-label="对话视图">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'chat'}
              className={`chat-view-tab${view === 'chat' ? ' active' : ''}`}
              onClick={() => setView('chat')}
            >
              对话
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'trajectory'}
              className={`chat-view-tab${view === 'trajectory' ? ' active' : ''}`}
              onClick={() => setView('trajectory')}
            >
              <NodeIndexOutlined />
              轨迹
              {traj.turns.length > 0 && (
                <span className="chat-view-tab-count">{traj.turns.length}</span>
              )}
            </button>
          </div>
        </div>

        {view === 'trajectory' ? (
          <TrajectoryPanel
            turns={traj.turns}
            loading={traj.loading}
            error={traj.error}
            onClose={() => setView('chat')}
          />
        ) : (
          <>
        <div className="chat-body" ref={bodyRef}>
          {empty ? (
            <div className="chat-welcome">
              <Welcome
                variant="borderless"
                icon={
                  <span
                    className="mc-avatar-emoji"
                    style={{
                      fontSize: 30,
                      width: 52,
                      height: 52,
                      borderRadius: 12,
                    }}
                  >
                    🤖
                  </span>
                }
                title={
                  activeModel
                    ? `你好，开始与 ${activeModel.display_name || activeModel.name} 对话`
                    : '选择一个模型开始对话'
                }
                description="模型与上下文用量都在下方输入框内，随时可切换。"
              />
            </div>
          ) : (
            <Bubble.List
              autoScroll
              className="chat-bubble-list"
              items={items}
              role={{
                assistant: {
                  placement: 'start',
                  avatar: <span className="mc-avatar-emoji">🤖</span>,
                },
                user: {
                  placement: 'end',
                  variant: 'filled',
                },
              }}
            />
          )}
        </div>

        <Composer
          models={models}
          modelId={conv?.model_id ?? chat.draftModelId}
          onModelChange={(id) => void switchModel(id)}
          usage={usage}
          value={input}
          onChange={setInput}
          onSubmit={(v) => void send(v)}
          streaming={streaming}
          onClear={() => void handleClear()}
        />
          </>
        )}
      </div>
    </div>
  );
}

function showVerboseIfAny(streaming: boolean, steps: VerboseStep[]) {
  return streaming && steps.length > 0;
}

export default ChatPage;
