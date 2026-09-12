import { get, post } from './http';
import { streamSSE } from './sse';
import type { Conversation, ConversationMessage } from './types';

/**
 * 对话域（阶段三）：会话与消息持久化，流式对话仍走 /api/chat/stream。
 * ID 契约：后端 i64 在 JSON 边界统一字符串化，model_id / conversation_id 均为 string。
 */
export const conversationApi = {
  list: (modelId: string) =>
    get<Conversation[]>(`/conversation/list?model_id=${modelId}`),
  create: (payload: { model_id: string; name?: string }) =>
    post<Conversation>('/conversation/create', payload),
  remove: (conversationId: string) =>
    post<null>('/conversation/delete', { conversation_id: conversationId }),
  messages: (conversationId: string) =>
    get<ConversationMessage[]>(
      `/conversation/messages?conversation_id=${conversationId}`,
    ),
  /** 追加一条消息（用户消息 / 助手最终稿各调一次） */
  appendMessage: (payload: {
    conversation_id: string;
    role: 'user' | 'assistant';
    content: string;
  }) => post<ConversationMessage>('/conversation/message/append', payload),
};

/**
 * 流式对话（真实后端契约）：POST /api/chat/stream，事件序见 service/chat.ts 的 SSE_EVENTS。
 * mock 模式下由 Vite 中间件按 conversation_id 分支提供假回复，两端契约一致。
 */
export function streamConversationChat(
  params: { conversation_id: string; content: string },
  onEvent: (event: string, data: unknown) => void,
): Promise<void> {
  return streamSSE('/api/chat/stream', params, onEvent);
}
