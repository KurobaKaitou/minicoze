import { useEffect, useRef, useState } from 'react';
import { App, Button, Input, Tag, Tooltip } from 'antd';
import {
  CheckCircleOutlined,
  ClearOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { SSE_EVENTS, streamChat, appendDelta } from '@/service/chat';
import { genId } from '@/utils/format';
import type { BotConfig, ChatMessage } from '@/service/types';
import { MarkdownMessage } from './MarkdownMessage';

interface Props {
  botId: number;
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

/** 右侧「预览与调试」聊天面板：SSE 流式输出 + 工作流执行过程卡片 */
export function DebugChat({ botId, botName, emoji, config }: Props) {
  const { message } = App.useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [verboseSteps, setVerboseSteps] = useState<VerboseStep[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const chatIdRef = useRef(genId());
  const bodyRef = useRef<HTMLDivElement>(null);

  // 消息变化（新增/流式增长）时滚到底部
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, verboseSteps]);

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
      await streamChat(
        { bot_id: botId, chat_id: chatIdRef.current, content },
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
          } else if (event === SSE_EVENTS.CHAT_FAILED) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === asstId ? { ...m, status: 'failed' } : m,
              ),
            );
          }
        },
      );
      // 兜底：流正常结束但没有收到 completed 事件
      setMessages((prev) =>
        prev.map((m) =>
          m.id === asstId && m.status === 'streaming'
            ? { ...m, status: 'completed' }
            : m,
        ),
      );
    } catch (e) {
      setMessages((prev) =>
        prev.map((m) => (m.id === asstId ? { ...m, status: 'failed' } : m)),
      );
      message.error(e instanceof Error ? e.message : '对话失败');
    } finally {
      setStreaming(false);
    }
  };

  const clearContext = () => {
    if (streaming) return;
    setMessages([]);
    setVerboseSteps([]);
    chatIdRef.current = genId();
  };

  const showGreeting = messages.length === 0;
  const canSend = input.trim().length > 0 && !streaming;
  const bgStyle =
    config.chat_background && /^#[0-9a-fA-F]{3,8}$/.test(config.chat_background)
      ? { background: config.chat_background }
      : undefined;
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

      <div className="debug-chat-body" ref={bodyRef} style={bgStyle}>
        {showGreeting && (
          <div className="msg-row assistant" style={{ display: 'block' }}>
            {config.opening_statement.trim() ? (
              <div className="greeting-bubble">
                <MarkdownMessage content={config.opening_statement} />
              </div>
            ) : (
              <div className="greeting-bubble">
                调试面板：输入消息开始与「{botName}」对话。
              </div>
            )}
            {config.suggested_questions.filter((q) => q.trim()).length > 0 && (
              <div className="suggest-chips">
                {config.suggested_questions
                  .filter((q) => q.trim())
                  .map((q, i) => (
                    <span
                      key={i}
                      className="suggest-chip"
                      onClick={() => send(q)}
                    >
                      {q}
                    </span>
                  ))}
              </div>
            )}
          </div>
        )}

        {messages.map((m) =>
          m.role === 'user' ? (
            <div className="msg-row user" key={m.id}>
              <div className="msg-bubble">{m.content}</div>
            </div>
          ) : (
            <div className="msg-row assistant" key={m.id}>
              <div className="msg-avatar">{emoji}</div>
              <div className="msg-with-verbose">
                {showVerbose && (
                  <div className="verbose-card">
                    <div className="verbose-card-title">
                      工作流执行过程 · {verboseSteps[0]?.workflow}
                    </div>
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
                          <Tag
                            color="processing"
                            style={{ marginLeft: 'auto' }}
                          >
                            执行中
                          </Tag>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <div
                  className={`msg-bubble${
                    m.status === 'streaming' ? ' streaming-cursor' : ''
                  }${m.status === 'failed' ? ' msg-failed' : ''}`}
                >
                  {m.content ? (
                    <MarkdownMessage content={m.content} />
                  ) : m.status === 'streaming' ? (
                    verboseSteps.length > 0 ? (
                      '执行工作流中…'
                    ) : (
                      '思考中…'
                    )
                  ) : (
                    <span className="msg-failed">回复失败，请重试</span>
                  )}
                </div>
              </div>
            </div>
          ),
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
        <div className="debug-chat-input">
          <Input.TextArea
            rows={2}
            maxLength={2000}
            placeholder={streaming ? '回复中…' : '输入消息调试智能体'}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onPressEnter={(e) => {
              if (!e.shiftKey) {
                e.preventDefault();
                if (canSend) send(input);
              }
            }}
          />
          <Button
            type="primary"
            icon={<SendOutlined />}
            disabled={!canSend}
            loading={streaming}
            onClick={() => send(input)}
          />
        </div>
        <div className="chat-input-hint">Enter 发送 · Shift + Enter 换行</div>
      </div>
    </div>
  );
}
