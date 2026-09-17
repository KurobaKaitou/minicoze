import { streamSSE } from './sse';
import type { ChatMessage } from './types';

/**
 * 对话 SSE 事件名。与后端的契约：POST /api/chat/stream 返回 text/event-stream，
 * 事件序：chat.created → (reasoning.delta* → reasoning.completed)? → message.delta*
 *   → message.completed → chat.completed → done
 * reasoning_* 为「思考过程」流（可选，随模型/意图出现）；后端按这套事件名下发即可，
 * 前端解析器已按事件名分发。
 */
export const SSE_EVENTS = {
  CHAT_CREATED: 'conversation.chat.created',
  MESSAGE_DELTA: 'conversation.message.delta',
  MESSAGE_COMPLETED: 'conversation.message.completed',
  CHAT_COMPLETED: 'conversation.chat.completed',
  CHAT_FAILED: 'conversation.chat.failed',
  /** 思考过程增量文本 */
  REASONING_DELTA: 'conversation.message.reasoning_delta',
  /** 思考过程结束（携带完整 reasoning 文本） */
  REASONING_COMPLETED: 'conversation.message.reasoning_completed',
  DONE: 'conversation.stream.done',
} as const;

export interface ChatStreamParams {
  /** agent_id（字符串雪花 ID）；后端 /api/chat/stream 当前只接受 conversation_id */
  bot_id: string;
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
