import { http } from 'msw';
import { ok } from '../helpers';
import type { Conversation, ConversationMessage } from '@/service/types';

/**
 * conversation 域 mock：会话与消息的内存持久化。
 * 流式对话本身走 /api/chat/stream（Vite 中间件），页面在流结束后
 * 调 appendMessage 把用户消息与助手最终稿存进来，刷新/切换会话可回放。
 * 注意：该域已对接真实后端时本文件会从 handlers 中摘除，保留以支持纯 mock 模式。
 */

let convSeq = 1;
let msgSeq = 1;

export const conversations: Conversation[] = [];
export const conversationMessages: ConversationMessage[] = [];

/** model_id 缺省时返回全部会话（跨模型），对齐后端 ListConversations 语义 */
function sortConvs(modelId: string) {
  return conversations
    .filter((c) => !modelId || c.model_id === modelId)
    .sort((a, b) => b.updated_at - a.updated_at);
}

export const conversationHandlers = [
  http.get('/api/conversation/list', ({ request }) => {
    const modelId = new URL(request.url).searchParams.get('model_id') ?? '';
    return ok(sortConvs(modelId));
  }),

  http.post('/api/conversation/create', async ({ request }) => {
    const body = (await request.json()) as {
      model_id?: string;
      name?: string;
    };
    const now = Date.now();
    const conv: Conversation = {
      conversation_id: `conv_${now.toString(36)}_${convSeq++}`,
      model_id: body.model_id ?? '',
      name: (body.name ?? '').trim() || '新对话',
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

  http.post('/api/conversation/update_model', async ({ request }) => {
    const body = (await request.json()) as {
      conversation_id?: string;
      model_id?: string;
    };
    const conv = conversations.find(
      (c) => c.conversation_id === body.conversation_id,
    );
    if (!conv) return ok(null);
    conv.model_id = body.model_id ?? conv.model_id;
    conv.updated_at = Date.now();
    return ok(conv);
  }),

  http.post('/api/conversation/clear_history', async ({ request }) => {
    // 后端语义：滚出新 section（O(1)），旧消息归档不删除；mock 简化为清空当前会话消息
    const body = (await request.json()) as { conversation_id?: string };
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
