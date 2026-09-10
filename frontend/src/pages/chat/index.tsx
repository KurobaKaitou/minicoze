import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { App, Button, Popconfirm, Select, Tooltip, Typography } from 'antd';
import {
  CheckCircleOutlined,
  ClearOutlined,
  DeleteOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { Bubble, Prompts, Sender, Think, Welcome } from '@ant-design/x';
import { botApi } from '@/service/bot';
import { conversationApi } from '@/service/conversation';
import { SSE_EVENTS, streamChat, appendDelta } from '@/service/chat';
import { genId, formatTime } from '@/utils/format';
import { MarkdownMessage } from '@/pages/bot/ide/components/MarkdownMessage';
import type { Bot, ChatMessage, Conversation } from '@/service/types';
import './chat.css';

interface VerboseStep {
  nodeId: string;
  title: string;
  workflow: string;
  status: 'running' | 'succeeded';
}

/** 独立对话页：选智能体 → 多会话管理 → 流式对话（历史可回放） */
export function ChatPage() {
  const { message } = App.useApp();
  const { data: bots = [] } = useQuery({
    queryKey: ['bots', 1],
    queryFn: () => botApi.list(1),
  });

  const [bot, setBot] = useState<Bot | null>(null);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [conv, setConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [verboseSteps, setVerboseSteps] = useState<VerboseStep[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  /** 程序内创建会话后跳过一次历史拉取(避免覆盖刚发的消息) */
  const skipHistoryRef = useRef(false);

  // 默认选中第一个智能体(渲染期重置模式)
  const [syncedBotsKey, setSyncedBotsKey] = useState('');
  if (!bot && bots.length > 0 && syncedBotsKey === '') {
    setSyncedBotsKey('init');
    setBot(bots[0]);
  }

  // bot 变化 → 拉会话列表(setState 在异步回调中)
  useEffect(() => {
    if (!bot) return;
    let cancelled = false;
    conversationApi
      .list(bot.bot_id)
      .then((list) => {
        if (!cancelled) setConvs(list);
      })
      .catch(() => {
        if (!cancelled) setConvs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [bot]);

  // 切会话 → 拉历史消息(setState 在异步回调中)
  useEffect(() => {
    if (skipHistoryRef.current) {
      skipHistoryRef.current = false;
      return;
    }
    if (!conv) {
      // 清空走微任务,绕开同步 setState-in-effect 限制
      void Promise.resolve().then(() => {
        setMessages([]);
        setVerboseSteps([]);
      });
      return;
    }
    let cancelled = false;
    conversationApi
      .messages(conv.conversation_id)
      .then((list) => {
        if (cancelled) return;
        setMessages(
          list.map((m) => ({
            id: m.message_id,
            role: m.role,
            type: 'answer' as const,
            content: m.content,
            status: 'completed' as const,
          })),
        );
        setVerboseSteps([]);
      })
      .catch(() => {
        if (!cancelled) setMessages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [conv?.conversation_id]);

  // 消息变化滚动到底部
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, verboseSteps]);

  const createConv = async (): Promise<Conversation | null> => {
    if (!bot) return null;
    try {
      const c = await conversationApi.create({ bot_id: bot.bot_id });
      setConvs((prev) => [c, ...prev]);
      skipHistoryRef.current = true;
      setConv(c);
      return c;
    } catch (e) {
      message.error(e instanceof Error ? e.message : '创建会话失败');
      return null;
    }
  };

  const removeConv = async (conversationId: string) => {
    try {
      await conversationApi.remove(conversationId);
      setConvs((prev) =>
        prev.filter((c) => c.conversation_id !== conversationId),
      );
      if (conv?.conversation_id === conversationId) setConv(null);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '删除失败');
    }
  };

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || streaming || !bot) return;
    setInput('');

    // 无会话则先建
    let target = conv;
    if (!target) {
      target = await createConv();
      if (!target) return;
    }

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

    // 持久化用户消息
    void conversationApi
      .appendMessage({
        conversation_id: target.conversation_id,
        role: 'user',
        content,
      })
      .catch(() => undefined);

    try {
      await streamChat(
        { bot_id: bot.bot_id, chat_id: target.conversation_id, content },
        (event, data) => {
          const d = data as {
            content?: string;
            node_id?: string;
            title?: string;
            workflow?: string;
          };
          if (event === SSE_EVENTS.MESSAGE_DELTA && d.content) {
            setMessages((prev) => appendDelta(prev, asstId, d.content ?? ''));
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
            // 持久化助手最终稿
            void conversationApi
              .appendMessage({
                conversation_id: target!.conversation_id,
                role: 'assistant',
                content: d.content ?? '',
              })
              .catch(() => undefined);
          } else if (event === SSE_EVENTS.CHAT_FAILED) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstId ? { ...m, status: 'failed' } : m,
              ),
            );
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
      // 首条消息后用内容更新会话标题
      if (target.title === '新对话') {
        const title = content.slice(0, 20);
        setConvs((prev) =>
          prev.map((c) =>
            c.conversation_id === target!.conversation_id ? { ...c, title } : c,
          ),
        );
      }
    } catch (e) {
      setMessages((prev) =>
        prev.map((m) => (m.id === asstId ? { ...m, status: 'failed' } : m)),
      );
      message.error(e instanceof Error ? e.message : '对话失败');
    } finally {
      setStreaming(false);
    }
  };

  const clearCurrent = () => {
    if (!conv || streaming) return;
    removeConv(conv.conversation_id);
  };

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
            {m.content ? (
              <MarkdownMessage content={m.content} />
            ) : streamingNow ? (
              <span className="text-tertiary">思考中…</span>
            ) : m.status === 'failed' ? (
              <span className="text-danger">回复失败，请重试</span>
            ) : null}
          </div>
        ),
      });
    }
    return list;
  }, [messages, verboseSteps]);

  const convMessages = messages.length > 0;

  return (
    <div className="chat-page">
      {/* 左侧:智能体 + 会话列表 */}
      <aside className="chat-sider">
        <div className="chat-sider-section">
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            智能体
          </Typography.Text>
          <Select
            style={{ width: '100%', marginTop: 6 }}
            value={bot?.bot_id}
            onChange={(v) => {
              setBot(bots.find((b) => b.bot_id === v) ?? null);
              setConv(null);
            }}
            options={bots.map((b) => ({
              value: b.bot_id,
              label: `${b.emoji} ${b.name}`,
            }))}
          />
        </div>

        <div className="chat-sider-section chat-conv-head">
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            会话
          </Typography.Text>
          <Tooltip title="新建会话">
            <Button
              size="small"
              icon={<PlusOutlined />}
              onClick={() => createConv()}
            />
          </Tooltip>
        </div>

        <div className="chat-conv-list">
          {convs.length === 0 ? (
            <Typography.Text
              type="secondary"
              style={{ fontSize: 12, padding: '8px 10px' }}
            >
              暂无会话,发送消息自动创建
            </Typography.Text>
          ) : (
            convs.map((c) => (
              <div
                key={c.conversation_id}
                className={`chat-conv-item${conv?.conversation_id === c.conversation_id ? ' active' : ''}`}
                onClick={() => setConv(c)}
              >
                <div className="chat-conv-item-main">
                  <div className="chat-conv-item-title">{c.title}</div>
                  <div className="chat-conv-item-time">
                    {formatTime(c.updated_at)}
                  </div>
                </div>
                <Popconfirm
                  title="删除会话"
                  okText="删除"
                  okButtonProps={{ danger: true }}
                  onConfirm={(e) => {
                    e?.stopPropagation();
                    removeConv(c.conversation_id);
                  }}
                  onCancel={(e) => e?.stopPropagation()}
                >
                  <Button
                    size="small"
                    type="text"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={(e) => e.stopPropagation()}
                  />
                </Popconfirm>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* 右侧:聊天区 */}
      <div className="chat-main">
        <div className="chat-main-header">
          <span>对话</span>
          <span className="chat-main-header-name">
            {bot ? `${bot.emoji} ${bot.name}` : '未选择智能体'}
          </span>
          <Tooltip title={streaming ? '回复中，请稍候' : '删除当前会话'}>
            <Button
              type="text"
              size="small"
              icon={<ClearOutlined />}
              disabled={streaming || !conv}
              onClick={clearCurrent}
              style={{ marginLeft: 'auto' }}
            />
          </Tooltip>
        </div>

        <div className="chat-body" ref={bodyRef}>
          {messages.length === 0 ? (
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
                    {bot?.emoji ?? '🤖'}
                  </span>
                }
                title={
                  bot ? `你好，我是 ${bot.name}` : '选择一个智能体开始对话'
                }
                description={
                  bot?.config.opening_statement.trim() ? (
                    <MarkdownMessage content={bot.config.opening_statement} />
                  ) : (
                    '在左侧选择智能体后，输入消息即可开始。'
                  )
                }
              />
              {bot &&
                bot.config.suggested_questions.filter((q) => q.trim()).length >
                  0 && (
                  <Prompts
                    wrap
                    className="chat-welcome-prompts"
                    items={bot.config.suggested_questions
                      .filter((q) => q.trim())
                      .map((q, i) => ({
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
              className="chat-bubble-list"
              items={items}
              role={{
                assistant: {
                  placement: 'start',
                  avatar: (
                    <span className="mc-avatar-emoji">
                      {bot?.emoji ?? '🤖'}
                    </span>
                  ),
                },
                user: {
                  placement: 'end',
                  variant: 'filled',
                },
              }}
            />
          )}
          {!conv && bot && (
            <Typography.Text
              type="secondary"
              style={{ textAlign: 'center', fontSize: 12, padding: 8 }}
            >
              当前消息将自动创建新会话
            </Typography.Text>
          )}
        </div>

        <div className="chat-footer">
          <Sender
            value={input}
            onChange={setInput}
            onSubmit={(msg) => send(msg)}
            loading={streaming}
            placeholder={
              !bot
                ? '请先选择智能体'
                : streaming
                  ? '回复中…'
                  : `输入消息与 ${bot.name} 对话`
            }
            disabled={!bot}
            submitType="enter"
            autoSize={{ minRows: 1, maxRows: 4 }}
            footer={
              <span className="chat-input-hint">
                {convMessages
                  ? 'Enter 发送 · 历史自动保存'
                  : 'Enter 发送 · Shift + Enter 换行'}
              </span>
            }
          />
        </div>
      </div>
    </div>
  );
}

function showVerboseIfAny(streaming: boolean, steps: VerboseStep[]) {
  return streaming && steps.length > 0;
}

export default ChatPage;
