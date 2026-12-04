import { streamSSE } from './sse';
import type {
  ChatMessage,
  KnowledgeCitation,
  KnowledgeRecall,
  ToolCallExt,
} from './types';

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
  /** 知识库召回结果（在答案之前到：卡片先出，正文后到） */
  KNOWLEDGE_RECALL: 'conversation.knowledge.recall',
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
  signal?: AbortSignal,
): Promise<void> {
  return streamSSE('/api/chat/stream', params, onEvent, signal);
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
  /**
   * 外部执行 id（workflow 工具的 workflow execution id）。
   * 由后端 payload 的 `ref_id` 透传；其它工具不下发。
   */
  ref_id?: string;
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

// ---------- 知识库召回 ----------
//
// 同一张召回卡片有两条来路，字段名还不一样：
//   - 事件 conversation.knowledge.recall：{query, citations, timings_ms, overlap, status}
//   - 落库正文 message_type='knowledge'：{query, status_code, citations, timings_ms, overlap, degraded}
// 组件不该知道这个差别，所以统一在 toKnowledgeRecall 里归一化。

/** conversation.knowledge.recall 的载荷 */
export interface KnowledgeRecallEvent {
  run_id?: string;
  /** 检索用的查询词（= 用户这一轮的问题） */
  query?: string;
  citations?: KnowledgeCitation[];
  /** 各路耗时（ms） */
  timings_ms?: Record<string, number>;
  /** 多路重叠度（只对单库有意义） */
  overlap?: Record<string, number>;
  /** 0 = 正常；非 0 = 检索失败，本轮已降级成普通回答 */
  status?: number;
}

/** 事件载荷 / 落库正文 → 统一结构；读不动返回 null（调用方据此决定跳过还是占位） */
export function toKnowledgeRecall(src: unknown): KnowledgeRecall | null {
  if (!src || typeof src !== 'object') return null;
  const raw = src as Record<string, unknown>;
  const status = raw.status_code ?? raw.status ?? 0;
  const statusNum = Number(status);
  return {
    query: typeof raw.query === 'string' ? raw.query : undefined,
    // 拿不到状态就按失败算：宁可在卡片上说「失败了」，也别假装这轮正常
    status_code: Number.isFinite(statusNum) ? statusNum : 1,
    citations: Array.isArray(raw.citations)
      ? (raw.citations as KnowledgeCitation[])
      : [],
    timings_ms: toNumberMap(raw.timings_ms),
    overlap: toNumberMap(raw.overlap),
    degraded: Array.isArray(raw.degraded)
      ? raw.degraded.map(Number).filter((n) => Number.isFinite(n))
      : undefined,
  };
}

/** 历史消息里召回卡片的正文（JSON 字符串）→ 统一结构 */
export function parseKnowledgeRecallContent(
  content: string,
): KnowledgeRecall | null {
  if (!content) return null;
  try {
    return toKnowledgeRecall(JSON.parse(content));
  } catch {
    return null;
  }
}

function toNumberMap(v: unknown): Record<string, number> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    const n = Number(val);
    if (Number.isFinite(n)) out[k] = n;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
