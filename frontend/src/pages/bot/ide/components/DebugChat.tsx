import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Bubble, Prompts, Sender, Think, Welcome } from '@ant-design/x';
import { Button, Spin, Tag, Tooltip } from 'antd';
import { CheckCircleOutlined, ClearOutlined } from '@ant-design/icons';
import { SSE_EVENTS, streamChat, appendDelta } from '@/service/chat';
import { conversationApi } from '@/service/conversation';
import { genId } from '@/utils/format';
import type { BotConfig, ChatMessage } from '@/service/types';
import { MarkdownMessage } from './MarkdownMessage';

interface Props {
  /** 后端 agent_id（雪花 ID 字符串），调试链路接通后作为对话归属 */
  agentId: string;
  botName: string;
  emoji: string;
  config: BotConfig;
}

/** 工作流执行过程步骤（verbose 事件） */
interface VerboseStep {
  nodeId: string;
  title: string;
  workflow: string;
  status: 'running' | 'succeeded';
}

/**
 * 板块三「预览与调试小助手」：基于 @ant-design/x 的流式聊天面板。
 * - 正文仍复用 MarkdownMessage（GFM + 代码高亮），不重复实现渲染。
 * - 思考过程（reasoning）用 <Think> 折叠块承载，流式累加。
 * - 工作流执行过程（verbose）作为回答前的过程卡片展示。
 */
export function DebugChat({ agentId, botName, emoji, config }: Props) {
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
        if (session.conversation_id && session.conversation_id !== '0') {
          convIdRef.current = session.conversation_id;
        }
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
        // 接口异常时按无历史处理,不阻塞调试主链路
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });
    return () => {
      cancelled = true;
    };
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

    try {
      // 首轮按 agent_id 起会话（后端据 agent 配置建会话并在 chat.created 回传 id）；
      // 后续轮次复用该 conversation_id，历史才连得上。
      // draft_mode: true —— 调试面板始终读草稿，IDE 里的改动立即生效；
      // 线上渠道（将来）不传此字段，读最新发布版本快照。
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
        };
        if (event === SSE_EVENTS.CHAT_CREATED) {
          // 后端据 agent_id 建好会话后回传 id：缓存下来，后续轮次复用它才连得上历史
          if (d.conversation_id) convIdRef.current = d.conversation_id;
        } else if (event === SSE_EVENTS.MESSAGE_DELTA && d.content) {
          setMessages((prev) => appendDelta(prev, asstId, d.content ?? ''));
        } else if (event === SSE_EVENTS.REASONING_DELTA && d.content) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstId
                ? { ...m, reasoning: (m.reasoning ?? '') + (d.content ?? '') }
                : m,
            ),
          );
        } else if (
          event === SSE_EVENTS.REASONING_COMPLETED &&
          d.reasoning != null
        ) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstId ? { ...m, reasoning: d.reasoning } : m,
            ),
          );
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
        } else if (event === 'workflow.node.succeeded') {
          setVerboseSteps((prev) =>
            prev.map((s) =>
              s.nodeId === d.node_id ? { ...s, status: 'succeeded' } : s,
            ),
          );
        } else if (event === SSE_EVENTS.MESSAGE_COMPLETED) {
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
        } else if (event === SSE_EVENTS.CHAT_FAILED) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstId
                ? { ...m, status: 'failed', error: d.msg ?? '' }
                : m,
            ),
          );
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
    } finally {
      setStreaming(false);
    }
  };

  /** 清除上下文：已有会话时滚新 section（后端 O(1)），否则下次发送重开一个调试会话 */
  const clearContext = () => {
    if (streaming) return;
    const conversationId = convIdRef.current;
    setMessages([]);
    setVerboseSteps([]);
    if (!conversationId) return;
    conversationApi.clearHistory(conversationId).catch(() => {
      // 会话可能已被删除：下次发送按 agent_id 重开
      convIdRef.current = null;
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
      <div className="debug-chat-header">
        <span>预览与调试</span>
        <span className="debug-chat-header-name">{botName}</span>
        <Tooltip title={streaming ? '回复中，请稍候' : '清除上下文'}>
          <Button
            type="text"
            size="small"
            icon={<ClearOutlined />}
            disabled={streaming || messages.length === 0}
            onClick={clearContext}
            style={{ marginLeft: 'auto' }}
          />
        </Tooltip>
      </div>

      <div className="debug-chat-body" style={bgStyle}>
        {restoring ? (
          <div
            className="debug-chat-loading"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 40,
            }}
          >
            <Spin tip="正在恢复调试上下文…" />
          </div>
        ) : showGreeting ? (
          <div className="debug-welcome">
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
                  {emoji}
                </span>
              }
              title={`你好，我是 ${botName}`}
              description={
                config.opening_statement.trim() ? (
                  <MarkdownMessage content={config.opening_statement} />
                ) : (
                  `调试面板：输入消息开始与「${botName}」对话。`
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
            restoring ? '正在恢复调试上下文…' : streaming ? '回复中…' : '输入消息调试智能体'
          }
          submitType="enter"
          autoSize={{ minRows: 1, maxRows: 4 }}
          footer={
            <span className="chat-input-hint">
              Enter 发送 · Shift + Enter 换行
            </span>
          }
        />
      </div>
    </div>
  );
}
