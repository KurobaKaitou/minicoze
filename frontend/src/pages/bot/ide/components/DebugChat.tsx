import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Bubble, Prompts, Sender, Think, Welcome } from '@ant-design/x';
import { Button, Spin, Tag, Tooltip } from 'antd';
import { CheckCircleOutlined, ClearOutlined } from '@ant-design/icons';
import { SSE_EVENTS, streamChat, appendDelta } from '@/service/chat';
import { conversationApi } from '@/service/conversation';
import { genId } from '@/utils/format';
import type { BotConfig, ChatMessage } from '@/service/types';
import { MarkdownMessage } from './MarkdownMessage';
import type { useTrajectory } from '../trajectory/useTrajectory';

/** 轨迹台账的句柄。由页面持有，对话只往里写，轨迹栏只读它渲染 */
export type TrajectoryApi = ReturnType<typeof useTrajectory>;

interface Props {
  /** 后端 agent_id（雪花 ID 字符串），作为对话归属 */
  agentId: string;
  botName: string;
  emoji: string;
  config: BotConfig;
  /** 台账句柄：每轮的过程写进去，清空上下文时同步重置 */
  traj: TrajectoryApi;
  /**
   * 会话 id 变化（建立 / 恢复 / 失效）时通知页面。
   * 轨迹是独立的一栏，要跟着会话走，所以这个事实由页面持有。
   */
  onConversationIdChange: (id: string | null) => void;
}

/** 工作流执行过程步骤（verbose 事件） */
interface VerboseStep {
  nodeId: string;
  title: string;
  workflow: string;
  status: 'running' | 'succeeded';
}

/**
 * 对话栏：与「调用轨迹」并排的实时测试区。
 *
 * - 正文复用 MarkdownMessage（GFM + 代码高亮）。
 * - 思考过程（reasoning）用 <Think> 折叠块承载，流式累加。
 * - 工作流执行过程（verbose）作为回答前的过程卡片展示。
 * - 每一轮的执行过程同时写入页面持有的轨迹台账（traj）。
 */
export function DebugChat({
  agentId,
  botName,
  emoji,
  config,
  traj,
  onConversationIdChange,
}: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [verboseSteps, setVerboseSteps] = useState<VerboseStep[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  /** 历史恢复中（进面板时查调试会话），恢复完成前禁用输入 */
  const [restoring, setRestoring] = useState(true);
  /**
   * 调试会话 id：挂载时从 debug_session 恢复；首轮对话由后端在
   * conversation.chat.created 事件回传。null 表示「还没有会话」。
   */
  const convIdRef = useRef<string | null>(null);

  // 进入面板时恢复调试上下文：后端按 (user, agent) 返回调试会话与近期消息。
  // 刷新/重进后不再出现「UI 空白但模型带着旧历史」的错位；失败则静默按新会话处理。
  useEffect(() => {
    let cancelled = false;
    // restoring 的置位放进微任务,避免在 effect 内同步 setState(级联渲染反模式)
    Promise.resolve().then(() => {
      if (!cancelled) setRestoring(true);
    });
    conversationApi
      .getDebugSession(agentId)
      .then((session) => {
        if (cancelled) return;
        const id =
          session.conversation_id && session.conversation_id !== '0'
            ? session.conversation_id
            : null;
        convIdRef.current = id;
        // 会话真相交给页面：轨迹栏要靠它决定拉哪份台账
        onConversationIdChange(id);
        setMessages(
          session.messages.map((m) => ({
            id: m.message_id,
            role: m.role,
            type: 'answer' as const,
            content: m.content,
            status: 'completed' as const,
            ...(m.reasoning_content ? { reasoning: m.reasoning_content } : {}),
          })),
        );
      })
      .catch(() => {
        // 接口异常时按无历史处理,不阻塞对话主链路
        if (!cancelled) onConversationIdChange(null);
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });
    return () => {
      cancelled = true;
    };
    // onConversationIdChange 由页面用 useCallback 稳定，无需进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || streaming) return;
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

    // ── 轨迹打点：开启本轮 ──
    // 智能体对话的模型与上下文由 agent 配置决定，这里不传 model/usage，
    // 轨迹侧会按「未知」渲染（不虚构数字）。
    const turnNumber = traj.beginTurn({
      content,
      usage: {
        messageCount: 0,
        usedTokens: 0,
        roundsLimit: 0,
        truncatedByRounds: false,
      },
      historyCount: 0,
    });
    let assistantId: string | null = null;
    let reasoningId: string | null = null;
    let firstTokenSeen = false;
    /** 流式累加缓冲：轨迹记录需要全文，不能只依赖 setState 的回调时序 */
    let reasoningText = '';
    let assistantText = '';
    /** 整轮是否失败（用于统一收口轨迹记录状态） */
    let failed = false;
    /** 后端 run_id：流中途由 message.completed / reasoning.completed 事件带回 */
    let liveRunId: string | undefined;

    try {
      // 首轮按 agent_id 起会话（后端据 agent 配置建会话并在 chat.created 回传 id）；
      // 后续轮次复用该 conversation_id，历史才连得上。
      // draft_mode: true —— 调试面板始终读草稿，IDE 里的改动立即生效。
      const streamParams = convIdRef.current
        ? { conversation_id: convIdRef.current, content, draft_mode: true }
        : { agent_id: agentId, content, draft_mode: true };
      await streamChat(streamParams, (event, data) => {
        const d = data as {
          conversation_id?: string;
          content?: string;
          reasoning?: string;
          msg?: string;
          node_id?: string;
          title?: string;
          workflow?: string;
          run_id?: string;
        };
        if (event === SSE_EVENTS.CHAT_CREATED) {
          // 后端据 agent_id 建好会话后回传 id：缓存下来，后续轮次复用它才连得上历史
          if (d.conversation_id) {
            convIdRef.current = d.conversation_id;
            // 通知页面：轨迹栏据此改为拉这条会话的台账
            onConversationIdChange(d.conversation_id);
          }
        } else if (event === SSE_EVENTS.MESSAGE_DELTA && d.content) {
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
            reasoningId = traj.openRecord(turnNumber, 'reasoning', '正在思考…');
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
          // 工作流节点作为「工具」记录进入台账：这一栏回答的就是
          // 「插件 / 知识库 / 数据库 什么时候被调用」
          const toolId = `t${turnNumber}-tool-${d.node_id ?? 'node'}`;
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
                content: String(d.msg ?? d.content ?? '服务端返回失败事件'),
              },
            ],
          });
        }
      });
      // 兜底：流正常结束但没有收到 completed 事件
      setMessages((prev) =>
        prev.map((m) =>
          m.id === asstId && m.status === 'streaming'
            ? { ...m, status: 'completed' }
            : m,
        ),
      );
    } catch {
      setMessages((prev) =>
        prev.map((m) => (m.id === asstId ? { ...m, status: 'failed' } : m)),
      );
      failed = true;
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
      traj.endTurn(turnNumber, {
        status: failed ? 'error' : 'complete',
        runId: liveRunId,
      });
      // 流已结束：后端在此之前已把本轮 run 落库，重拉一次让服务端数据接管这一轮
      void traj.refresh();
    }
  };

  /**
   * 清除上下文：已有会话时滚新 section（后端 O(1)），否则下次发送重开一个调试会话。
   *
   * 关键顺序：必须等 clearHistory 成功后再重拉轨迹 —— 两者并发时，
   * 轨迹请求可能在清空落库前就返回旧 section 的数据，UI 会残留已清空的轮次。
   */
  const clearContext = () => {
    if (streaming) return;
    const conversationId = convIdRef.current;
    setMessages([]);
    setVerboseSteps([]);
    // 本地打点先丢掉：清空后轮次应从第 1 轮重新计数
    traj.reset();
    if (!conversationId) return;
    conversationApi
      .clearHistory(conversationId)
      .then(() => {
        // 清空已落库，此时重拉才能拿到新 section（空台账）
        void traj.load(conversationId);
      })
      .catch(() => {
        // 会话可能已被删除：下次发送按 agent_id 重开
        convIdRef.current = null;
        // 会话没了，轨迹也应清空，不能留着旧会话的台账
        onConversationIdChange(null);
      });
  };

  const showGreeting = !restoring && messages.length === 0;
  const showVerbose = verboseSteps.length > 0;

  // 输入 / 唤起快捷指令
  const commands = (config.shortcut_commands ?? []).filter((c) =>
    c.name.trim(),
  );
  const showCommandMenu = input.startsWith('/') && commands.length > 0;
  const commandKeyword = input.slice(1).toLowerCase();
  const filteredCommands = commands.filter((c) =>
    c.name.toLowerCase().includes(commandKeyword),
  );

  const suggested = config.suggested_questions.filter((q) => q.trim());

  /** 组装消息列表项（Bubble.List.items） */
  const items = useMemo(() => {
    const list: {
      key: string;
      role: string;
      content: ReactNode;
    }[] = [];

    for (const m of messages) {
      if (m.role === 'user') {
        list.push({ key: m.id, role: 'user', content: m.content });
        continue;
      }
      const streamingNow = m.status === 'streaming';
      const hasVerbose = showVerbose && streamingNow;
      const isThinking = streamingNow && !m.content && m.reasoning;
      const isWaitingWorkflow =
        streamingNow && !m.content && !m.reasoning && showVerbose;
      const failed = m.status === 'failed';

      list.push({
        key: m.id,
        role: 'assistant',
        content: (
          <div className="mc-assistant-content">
            {hasVerbose && verboseSteps.length > 0 && (
              <Think
                loading={verboseSteps.some((s) => s.status === 'running')}
                title={`工作流执行过程 · ${verboseSteps[0]?.workflow ?? ''}`}
                className="mc-think"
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
                      {s.status === 'running' && (
                        <Tag color="processing" style={{ marginLeft: 'auto' }}>
                          执行中
                        </Tag>
                      )}
                    </div>
                  ))}
                </div>
              </Think>
            )}
            {isThinking ? (
              <div className="mc-thinking-row">
                <Think loading title="思考过程" className="mc-think">
                  <MarkdownMessage content={m.reasoning ?? ''} />
                </Think>
              </div>
            ) : m.reasoning ? (
              <Think
                title="思考过程"
                className="mc-think"
                defaultExpanded={false}
              >
                <MarkdownMessage content={m.reasoning ?? ''} />
              </Think>
            ) : null}
            {m.content ? (
              <MarkdownMessage content={m.content} />
            ) : isWaitingWorkflow ? (
              <span className="text-tertiary">执行工作流中…</span>
            ) : streamingNow ? (
              <span className="text-tertiary">思考中…</span>
            ) : failed ? (
              <span className="text-danger">
                {m.error || '回复失败，请重试'}
              </span>
            ) : null}
          </div>
        ),
      });
    }
    return list;
  }, [messages, verboseSteps, showVerbose]);

  const bgStyle =
    config.chat_background && /^#[0-9a-fA-F]{3,8}$/.test(config.chat_background)
      ? { background: config.chat_background }
      : undefined;

  return (
    <div className="debug-chat">
      <div className="debug-chat-body" style={bgStyle}>
        {restoring ? (
          <div className="debug-chat-loading">
            <Spin tip="正在恢复调试上下文…" />
          </div>
        ) : showGreeting ? (
          <div className="debug-welcome">
            <Welcome
              variant="borderless"
              icon={
                <span className="mc-avatar-emoji mc-avatar-lg">{emoji}</span>
              }
              title={`你好，我是 ${botName}`}
              description={
                config.opening_statement.trim() ? (
                  <MarkdownMessage content={config.opening_statement} />
                ) : (
                  `输入消息开始与「${botName}」对话。`
                )
              }
            />
            {suggested.length > 0 && (
              <Prompts
                wrap
                className="debug-welcome-prompts"
                items={suggested.map((q, i) => ({
                  key: String(i),
                  icon: '💬',
                  label: q,
                }))}
                onItemClick={(info) => send(info.data.label as string)}
              />
            )}
          </div>
        ) : (
          <Bubble.List
            autoScroll
            className="mc-bubble-list"
            items={items}
            role={{
              assistant: {
                placement: 'start',
                avatar: <span className="mc-avatar-emoji">{emoji}</span>,
              },
              user: {
                placement: 'end',
                variant: 'filled',
              },
            }}
          />
        )}
      </div>

      <div className="debug-chat-footer">
        {showCommandMenu && filteredCommands.length > 0 && (
          <div className="command-menu">
            {filteredCommands.map((c) => (
              <div
                key={c.name}
                className="command-menu-item"
                onClick={() => {
                  const text = c.content.trim() || `/${c.name}`;
                  setInput('');
                  send(text);
                }}
              >
                <b>/{c.name}</b>
                <span className="command-menu-desc">
                  {c.description || c.content.slice(0, 40)}
                </span>
              </div>
            ))}
          </div>
        )}
        <Sender
          value={input}
          onChange={setInput}
          onSubmit={(msg) => send(msg)}
          loading={streaming}
          disabled={restoring}
          placeholder={
            restoring ? '正在恢复对话…' : streaming ? '回复中…' : '输入消息测试'
          }
          submitType="enter"
          autoSize={{ minRows: 1, maxRows: 4 }}
          footer={<ClearContextButton onClick={clearContext} disabled={streaming || messages.length === 0} />}
        />
      </div>
    </div>
  );
}

/** 输入区底部的次要操作：清空上下文。放在 footer 而不是头部，避免抢视线 */
function ClearContextButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <span className="chat-input-hint">
      <Tooltip title="清空上下文会滚出新分节，历史仍保留">
        <Button
          type="text"
          size="small"
          icon={<ClearOutlined />}
          disabled={disabled}
          onClick={onClick}
          className="chat-clear-btn"
        >
          清空上下文
        </Button>
      </Tooltip>
    </span>
  );
}

export default DebugChat;
