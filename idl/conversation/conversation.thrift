namespace go conversation

// 对话域 API(阶段 3:会话与消息持久化;阶段 4 收敛为「智能体运行时」)
//
// 范围(重要):本文件只保留 **智能体运行时** 需要的三个接口 ——
//   * trajectory     执行轨迹台账(Agent IDE 的「调用轨迹」栏)
//   * debug_session  调试会话恢复(Agent IDE 打开时回填历史)
//   * clear_history  清空上下文(滚新 section)
//
// 已移除(裸模型对话降级为不可用 UI 后成为死接口):
//   list / create / delete / update_model / messages / message/append
//   会话的创建与消息落库现在全部由 chat 域在 StreamChat 内部完成
//   (见 application/chat/chat.go),前端不再需要这些通道。
//
// 约定:
//   * 所有 i64 ID 在 JSON 边界字符串化(agw.js_conv/api.js_conv),与 passport.User.id 同约定
//   * user_id/creator_id 一律不出现在请求体,应用层从 session 取(ctxutil.MustGetUIDFromCtx)
//   * 响应统一 { code, msg, data } 壳,code=0 成功
//   * 流式对话(POST /api/chat/stream,SSE)不在本文件,单独 IDL 定义

struct EmptyData {
}

struct ClearHistoryRequest {
    1: required i64 conversation_id (agw.js_conv = "str", api.js_conv = "true")
}

struct ClearHistoryResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

// ============ 执行轨迹 ============

// 轨迹内的一条消息(user / assistant,时间正序)
struct TrajectoryMessage {
    1: required i64 message_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string role // user / assistant
    3: required string message_type
    4: required string content
    5: optional string reasoning_content // 思考过程(assistant 可选)
    6: optional string ext
    7: required i64 created_at // unix milliseconds
}

// 一次模型请求(后端 run_record 一行)
struct TrajectoryRun {
    1: required i64 run_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string status // created / in_progress / completed / failed
    3: required i64 model_id (agw.js_conv = "str", api.js_conv = "true")
    4: required string model_name // run 时使用的模型名(join model_info)
    5: optional string provider_name // 供应商显示名
    6: optional i64 context_window
    7: optional i64 max_output_tokens
    8: required i64 created_at // 请求发起时刻(ms):run_record 落库时间
    9: required i64 first_token_at // 首 token 时刻(ms);0=未收到(失败/未上报)
    10: required i64 completed_at // 完成时刻(ms);0=未完成
    11: required i64 failed_at // 失败时刻(ms);0=未失败
    12: optional string last_error // 失败原因
    13: optional i64 input_tokens // 0 或未上报时前端显示「未报告」
    14: optional i64 output_tokens
    15: required list<TrajectoryMessage> messages // 本轮消息,时间正序
    16: optional i32 history_count
    17: optional i32 history_rounds
    18: optional string model_name_snapshot
    19: optional i64 cost // 微美元;无定价或未上报时为 0
    20: optional string pricing // 落库时的定价快照(jsonb 字符串)
}

struct ListTrajectoryRequest {
    1: required i64 conversation_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional i32 limit // 不传由后端兜底(默认 50),按 run_id 升序
    3: optional bool current_section_only // true=只看当前 section(清空上下文后隔离);默认 false=全部历史
}

struct ListTrajectoryResponse {
    1: required i32 code
    2: required string msg
    3: required list<TrajectoryRun> data
}

// ============ 执行片段（阶段 7）============

// 一次 run 下的执行片段：llm 每轮一条 / tool 每次一条 / retrieval 每轮对话一条
struct SpanInfo {
    1: required i64 span_id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 run_id (agw.js_conv = "str", api.js_conv = "true")
    3: optional i64 parent_span_id (agw.js_conv = "str", api.js_conv = "true")
    4: required string span_type // llm / tool / retrieval / node(预留)
    5: required string name
    6: required string status // ok / error / degraded
    7: required i64 start_at // unix milliseconds
    8: required i64 end_at
    9: required i64 duration_ms
    10: optional i64 prompt_tokens
    11: optional i64 completion_tokens
    12: optional string meta // jsonb 原样透传
}

struct ListTrajectorySpansRequest {
    1: required i64 run_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional i32 limit // 不传由后端兜底(默认 100),按 start_at 升序
}

struct ListTrajectorySpansResponse {
    1: required i32 code
    2: required string msg
    3: required list<SpanInfo> data
}

// ============ 调试会话 ============

struct DebugMessage {
    1: required i64 message_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string role // user / assistant
    3: required string content
    4: required string message_type
    5: optional string reasoning_content
    6: required string ext
    7: required i64 created_at // unix milliseconds
}

struct DebugSessionData {
    1: required i64 conversation_id (agw.js_conv = "str", api.js_conv = "true") // 无会话时为 "0"
    2: required list<DebugMessage> messages // 按时间正序,默认最多 100 条
}

struct DebugSessionRequest {
    1: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
}

struct DebugSessionResponse {
    1: required i32 code
    2: required string msg
    3: required DebugSessionData data
}

service ConversationService {
    ClearHistoryResponse ClearHistory(1: ClearHistoryRequest request) (api.post = "/api/conversation/clear_history")

    ListTrajectoryResponse ListTrajectory(1: ListTrajectoryRequest request) (api.get = "/api/conversation/trajectory")

    DebugSessionResponse GetDebugSession(1: DebugSessionRequest request) (api.get = "/api/conversation/debug_session")

    ListTrajectorySpansResponse ListTrajectorySpans(1: ListTrajectorySpansRequest request) (api.get = "/api/conversation/trajectory/spans")
}
