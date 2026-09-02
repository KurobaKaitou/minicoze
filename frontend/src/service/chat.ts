import { streamSSE } from './sse';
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

export async function streamChat(
  params: ChatStreamParams,
  onEvent: (event: string, data: unknown) => void,
): Promise<void> {
  return streamSSE('/api/chat/stream', params, onEvent);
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
