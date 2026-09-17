import { get, post } from './http';
import { streamSSE } from './sse';
import type {
  Conversation,
  ConversationMessage,
  DebugSession,
  TrajectoryRun,
} from './types';

/**
 * 对话域（阶段三）：会话与消息持久化，流式对话仍走 /api/chat/stream。
 * ID 契约：后端 i64 在 JSON 边界统一字符串化，model_id / conversation_id 均为 string。
 */
export const conversationApi = {
  /** 不传 model_id 返回全部会话（跨模型），按更新时间倒序 */
  list: (modelId?: string) =>
    get<Conversation[]>(
      modelId
        ? `/conversation/list?model_id=${modelId}`
        : '/conversation/list',
    ),
  create: (payload: { model_id: string; name?: string }) =>
    post<Conversation>('/conversation/create', payload),
  remove: (conversationId: string) =>
    post<null>('/conversation/delete', { conversation_id: conversationId }),
  /** 中途换模型：更新会话的模型绑定，下一轮对话生效（历史保留） */
  updateModel: (payload: { conversation_id: string; model_id: string }) =>
    post<Conversation>('/conversation/update_model', payload),
  /** 清空上下文：后端滚出新 section（O(1)），旧消息归档不删除，历史不再参与对话 */
  clearHistory: (conversationId: string) =>
    post<null>('/conversation/clear_history', { conversation_id: conversationId }),
  /** limit 不传由后端兜底（默认 100）；上下文用量估算需要更多历史时显式传 */
  messages: (conversationId: string, limit?: number) =>
    get<ConversationMessage[]>(
      `/conversation/messages?conversation_id=${conversationId}` +
        (limit ? `&limit=${limit}` : ''),
    ),
  /** 追加一条消息（用户消息 / 助手最终稿各调一次） */
  appendMessage: (payload: {
    conversation_id: string;
    role: 'user' | 'assistant';
    content: string;
  }) => post<ConversationMessage>('/conversation/message/append', payload),
  /**
   * 调用轨迹：按 run 正序返回该会话的模型请求台账（含每轮消息）。
   * current_section_only 默认 false —— 返回全部历史，包含「清空上下文」之前
   * 归档的轮次；轨迹是执行日志，清空上下文不该把它一起抹掉。
   */
  trajectory: (params: {
    conversationId: string;
    limit?: number;
    currentSectionOnly?: boolean;
  }) =>
    get<TrajectoryRun[]>(
      `/conversation/trajectory?conversation_id=${params.conversationId}` +
        (params.limit ? `&limit=${params.limit}` : '') +
        (params.currentSectionOnly ? '&current_section_only=true' : ''),
    ),
  /** Agent IDE 打开时恢复调试上下文:按 agent 查调试会话与近期消息(无会话时 conversation_id="0") */
  getDebugSession: (agentId: string) =>
    get<DebugSession>(
      `/conversation/debug_session?agent_id=${encodeURIComponent(agentId)}`,
    ),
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
