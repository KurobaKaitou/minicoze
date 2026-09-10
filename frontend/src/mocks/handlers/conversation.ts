import { http } from 'msw';
import { ok } from '../helpers';
import type { Conversation, ConversationMessage } from '@/service/types';

/**
 * conversation 域 mock：会话与消息的内存持久化。
 * 流式对话本身走 /api/chat/stream（Vite 中间件），页面在流结束后
 * 调 appendMessage 把用户消息与助手最终稿存进来，刷新/切换会话可回放。
 */

let convSeq = 1;
let msgSeq = 1;

export const conversations: Conversation[] = [];
export const conversationMessages: ConversationMessage[] = [];

function sortConvs(botId: number) {
  return conversations
    .filter((c) => c.bot_id === botId)
    .sort((a, b) => b.updated_at - a.updated_at);
}

export const conversationHandlers = [
  http.get('/api/conversation/list', ({ request }) => {
    const botId = Number(new URL(request.url).searchParams.get('bot_id') ?? 0);
    return ok(sortConvs(botId));
  }),

  http.post('/api/conversation/create', async ({ request }) => {
    const body = (await request.json()) as {
      bot_id?: number;
      title?: string;
    };
    const now = Date.now();
    const conv: Conversation = {
      conversation_id: `conv_${now.toString(36)}_${convSeq++}`,
      bot_id: Number(body.bot_id ?? 0),
      title: (body.title ?? '').trim() || '新对话',
      created_at: now,
      updated_at: now,
    };
    conversations.push(conv);
    return ok(conv);
  }),

  http.post('/api/conversation/delete', async ({ request }) => {
    const body = (await request.json()) as { conversation_id?: string };
    const idx = conversations.findIndex(
      (c) => c.conversation_id === body.conversation_id,
    );
    if (idx >= 0) conversations.splice(idx, 1);
    for (let i = conversationMessages.length - 1; i >= 0; i--) {
      if (conversationMessages[i].conversation_id === body.conversation_id) {
        conversationMessages.splice(i, 1);
      }
    }
    return ok(null);
  }),

  http.get('/api/conversation/messages', ({ request }) => {
    const id = new URL(request.url).searchParams.get('conversation_id') ?? '';
    return ok(
      conversationMessages
        .filter((m) => m.conversation_id === id)
        .sort((a, b) => a.created_at - b.created_at),
    );
  }),

  http.post('/api/conversation/message/append', async ({ request }) => {
    const body = (await request.json()) as {
      conversation_id?: string;
      role?: 'user' | 'assistant';
      content?: string;
    };
    const msg: ConversationMessage = {
      message_id: `msg_${Date.now().toString(36)}_${msgSeq++}`,
      conversation_id: body.conversation_id ?? '',
      role: body.role ?? 'user',
      type: 'answer',
      content: body.content ?? '',
      created_at: Date.now(),
    };
    conversationMessages.push(msg);
    const conv = conversations.find(
      (c) => c.conversation_id === body.conversation_id,
    );
    if (conv) conv.updated_at = Date.now();
    return ok(msg);
  }),
];
