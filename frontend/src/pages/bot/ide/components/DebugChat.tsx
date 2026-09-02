import { useEffect, useRef, useState } from 'react';
import { App, Button, Input, Tooltip } from 'antd';
import { ClearOutlined, SendOutlined } from '@ant-design/icons';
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

/** 右侧「预览与调试」聊天面板：SSE 流式输出 */
export function DebugChat({ botId, botName, emoji, config }: Props) {
  const { message } = App.useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const chatIdRef = useRef(genId());
  const bodyRef = useRef<HTMLDivElement>(null);

  // 消息变化（新增/流式增长）时滚到底部
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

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
    setStreaming(true);

    try {
      await streamChat(
        { bot_id: botId, chat_id: chatIdRef.current, content },
        (event, data) => {
          const d = data as { content?: string };
          if (event === SSE_EVENTS.MESSAGE_DELTA && d.content) {
            setMessages((prev) => appendDelta(prev, asstId, d.content ?? ''));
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
    chatIdRef.current = genId();
  };

  const showGreeting = messages.length === 0;
  const canSend = input.trim().length > 0 && !streaming;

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

      <div className="debug-chat-body" ref={bodyRef}>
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
              <div
                className={`msg-bubble${
                  m.status === 'streaming' ? ' streaming-cursor' : ''
                }${m.status === 'failed' ? ' msg-failed' : ''}`}
              >
                {m.content ? (
                  <MarkdownMessage content={m.content} />
                ) : m.status === 'streaming' ? (
                  '思考中…'
                ) : (
                  <span className="msg-failed">回复失败，请重试</span>
                )}
              </div>
            </div>
          ),
        )}
      </div>

      <div className="debug-chat-footer">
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
