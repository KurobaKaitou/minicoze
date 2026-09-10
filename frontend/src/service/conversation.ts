import { get, post } from './http';
import type { Conversation, ConversationMessage } from './types';

/** 对话域（阶段三）：会话与消息持久化，流式对话仍走 /api/chat/stream */
export const conversationApi = {
  list: (botId: number) =>
    get<Conversation[]>(`/conversation/list?bot_id=${botId}`),
  create: (payload: { bot_id: number; title?: string }) =>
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
