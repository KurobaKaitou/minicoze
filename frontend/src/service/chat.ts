import { streamSSE } from './sse';
import type { ChatMessage } from './types';

/**
 * 对话 SSE 事件名。与后端的契约：POST /api/chat/stream 返回 text/event-stream，
 * 事件序：chat.created → (reasoning.delta* → reasoning.completed)? → message.delta*
 *   → message.completed → chat.completed → done
 * reasoning_* 为「思考过程」流（可选，随模型/意图出现）；后端按这套事件名下发即可，
 * 前端解析器已按事件名分发。
 *
 * 失败分支：任意阶段出错下发 conversation.chat.failed（data.msg 为原因），
 * 随后 conversation.stream.done；前端把该轮气泡标记为失败并展示 msg。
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

/**
 * 流式对话入参：conversation_id 与 agent_id 二选一（编译期互斥）。
 * - conversation_id：已有会话继续对话（对话页）
 * - agent_id：以智能体身份起一轮对话（Agent IDE 调试 / 线上渠道）。
 *   后端据 agent 的 prompt / model_info / context_rounds 建立或复用会话，
 *   并在 conversation.chat.created 事件里回传 conversation_id 供后续轮次复用。
 *
 * draft_mode（agent_id 场景下有意义）：
 * - true  = 调试：读 single_agent_draft，草稿改动立即生效（Agent IDE 用）
 * - false/缺省 = 线上：读最新发布的 single_agent_version 快照，草稿改动不影响
 */
export type ChatStreamParams = { content: string; draft_mode?: boolean } & (
  | { conversation_id: string; agent_id?: never }
  | { agent_id: string; conversation_id?: never }
);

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
