import { get, post } from './http';
import type { DebugSession, TrajectoryRun, TrajectorySpan } from './types';

/**
 * 对话域（阶段三）：会话清理、执行轨迹与调试会话恢复。
 * 流式对话走 /api/chat/stream（见 service/chat.ts）。
 * ID 契约：后端 i64 在 JSON 边界统一字符串化，conversation_id / agent_id 均为 string。
 */
export const conversationApi = {
  /** 清空上下文：后端滚出新 section（O(1)），旧消息归档不删除，历史不再参与对话 */
  clearHistory: (conversationId: string) =>
    post<null>('/conversation/clear_history', { conversation_id: conversationId }),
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
      `/conversation/trajectory?conversation_id=${encodeURIComponent(params.conversationId)}` +
        (params.limit ? `&limit=${params.limit}` : '') +
        (params.currentSectionOnly ? '&current_section_only=true' : ''),
    ),
  /** 单次 run 的执行片段（阶段 7 trace_span）：llm/tool/retrieval，按 start_at 升序 */
  listTrajectorySpans: (runId: string, limit?: number) =>
    get<TrajectorySpan[]>(
      `/conversation/trajectory/spans?run_id=${encodeURIComponent(runId)}` +
        (limit ? `&limit=${limit}` : ''),
    ),
  /** Agent IDE 打开时恢复调试上下文:按 agent 查调试会话与近期消息(无会话时 conversation_id="0") */
  getDebugSession: (agentId: string) =>
    get<DebugSession>(
      `/conversation/debug_session?agent_id=${encodeURIComponent(agentId)}`,
    ),
};
