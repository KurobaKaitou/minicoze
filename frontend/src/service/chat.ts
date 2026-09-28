import { streamSSE } from './sse';
import type { ChatMessage, ToolCallExt } from './types';

/**
 * 对话 SSE 事件名。与后端的契约：POST /api/chat/stream 返回 text/event-stream。
 *
 * 事件序：
 *   chat.created
 *     → (reasoning.delta* → reasoning.completed)?
 *     → message.delta*
 *     → ( tool.call → tool.result )*      ← 工具轮次，可以有 0..N 轮
 *     → message.delta*                    ← 工具返回后模型继续吐字
 *     → message.completed → chat.completed → done
 *
 * ⚠️ 工具轮次夹在两次 message.delta 之间：模型可能先吐一句「我查一下」，
 * 再发起工具调用，工具返回后接着吐最终回答。所以工具卡片**不能简单挂在列表末尾**，
 * 要插在当前已流出的正文之前（详见 DebugChat 里的插入逻辑）。
 *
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
  /** 工具调用发起（模型已决定调哪个工具、参数已定） */
  TOOL_CALL: 'conversation.tool.call',
  /** 工具调用返回（状态码 / 耗时 / 返回原文） */
  TOOL_RESULT: 'conversation.tool.result',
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

/** conversation.tool.call 的载荷 */
export interface ToolCallEvent {
  /** 模型给的调用 id：与 tool.result 配对用 */
  tool_call_id: string;
  /** 模型请求的函数名 */
  call_name: string;
  /** 参数的 JSON 原文（保留字符串：可能是坏 JSON，界面上要能看见坏的样子） */
  arguments?: string;
  /** 工具真名；后端没匹配到对应工具时不下发 */
  tool_name?: string;
  /** 所属插件名 */
  plugin_name?: string;
}

/** conversation.tool.result 的载荷 */
export interface ToolResultEvent {
  tool_call_id: string;
  call_name: string;
  tool_name?: string;
  plugin_name?: string;
  /** HTTP 状态码；网络层失败（连不上 / 超时）为 0 */
  status?: number;
  /** 后端计时的耗时（ms） */
  cost_ms?: number;
  /** 工具返回原文，可能不是 JSON */
  result?: string;
  /** 失败原因；成功时不带这个字段 */
  error?: string;
}

// ---------- 工具消息的解析 ----------
//
// 后端把工具调用存成两条消息：function_call（Content = tool_calls 数组）与
// tool_response（Content = 返回原文，Ext = 元信息）。流式过程中则是两个 SSE 事件。
// 下面这组解析器是「把线上形状读成结构化数据」的唯一入口，
// 对话页与轨迹页共用 —— 两边各写一份迟早会漂移。

/** function_call 消息的 Content：tool_calls 数组 */
export interface RawToolCall {
  id?: string;
  function?: { name?: string; arguments?: string };
}

/**
 * 解析 tool_calls。
 * 坏 JSON / 老数据一律返回空数组：解析失败不该让整页崩，
 * 上层看到空数组会走「参数未记录」的降级路径。
 */
export function parseToolCalls(content: string): RawToolCall[] {
  try {
    const parsed: unknown = JSON.parse(content);
    return Array.isArray(parsed) ? (parsed as RawToolCall[]) : [];
  } catch {
    return [];
  }
}

/** 解析 tool_response 消息的 Ext：{call_id, tool_name, plugin, status, cost_ms, plugin_status} */
export function parseToolCallExt(raw?: string): ToolCallExt {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as ToolCallExt) : {};
  } catch {
    return {};
  }
}

/** 解析 function_call 消息 Ext 里的 call_ids（Content 解析不出来时的兜底） */
export function parseCallIds(raw?: string): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { call_ids?: unknown };
    return Array.isArray(parsed?.call_ids) ? parsed.call_ids.map(String) : [];
  } catch {
    return [];
  }
}
