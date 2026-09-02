import type { ChatMessage } from './types';

/**
 * 对话 SSE 事件名。与后端的契约：POST /api/chat/stream 返回 text/event-stream，
 * 事件序：chat.created → message.delta* → message.completed → chat.completed → done
 * 后端按这套事件名下发即可，前端解析器已按事件名分发。
 */
export const SSE_EVENTS = {
  CHAT_CREATED: 'conversation.chat.created',
  MESSAGE_DELTA: 'conversation.message.delta',
  MESSAGE_COMPLETED: 'conversation.message.completed',
  CHAT_COMPLETED: 'conversation.chat.completed',
  CHAT_FAILED: 'conversation.chat.failed',
  DONE: 'done',
} as const;

export interface ChatStreamParams {
  bot_id: number;
  chat_id: string;
  content: string;
}

/**
 * 用 fetch + ReadableStream 解析 SSE（对话是 POST，不能用 EventSource）。
 * 每收到一个事件回调 onEvent(event, data)；data 为 JSON（解析失败时是原始字符串）。
 */
export async function streamChat(
  params: ChatStreamParams,
  onEvent: (event: string, data: unknown) => void,
): Promise<void> {
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  if (!res.ok || !res.body) {
    throw new Error(`对话请求失败（HTTP ${res.status}）`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatch = (raw: string) => {
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) return;
    const dataStr = dataLines.join('\n');
    try {
      onEvent(event, JSON.parse(dataStr));
    } catch {
      onEvent(event, dataStr);
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep = buffer.indexOf('\n\n');
    while (sep >= 0) {
      dispatch(buffer.slice(0, sep));
      buffer = buffer.slice(sep + 2);
      sep = buffer.indexOf('\n\n');
    }
  }
  if (buffer.trim()) dispatch(buffer);
}

/** 供聊天组件使用的增量拼接辅助 */
export function appendDelta(
  messages: ChatMessage[],
  msgId: string,
  delta: string,
): ChatMessage[] {
  return messages.map((m) =>
    m.id === msgId ? { ...m, content: m.content + delta } : m,
  );
}
