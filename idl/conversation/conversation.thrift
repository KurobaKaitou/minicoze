namespace go conversation

// 对话域 API(阶段 3:会话与消息持久化)
// 约定:
//   * 所有 i64 ID 在 JSON 边界字符串化(agw.js_conv/api.js_conv),与 passport.User.id 同约定
//   * user_id/creator_id 一律不出现在请求体,应用层从 session 取(ctxutil.MustGetUIDFromCtx)
//   * 响应统一 { code, msg, data } 壳,code=0 成功
//   * 流式对话(POST /api/chat/stream,SSE)不在本文件,单独IDL定义
// 阶段 4 引入 bot(agent)时:ConversationInfo 增加 agent_id,请求不变

struct EmptyData {
}

// ============ Conversation ============

struct ConversationInfo {
    1: required i64 conversation_id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 model_id (agw.js_conv = "str", api.js_conv = "true") // 阶段 3 绑定裸模型;阶段 4 增加 agent_id
    3: required string name // 对齐 domain/原版词汇;不传默认「新对话」
    4: required i64 created_at // unix milliseconds
    5: required i64 updated_at // unix milliseconds
}

struct ListConversationsRequest {
    1: optional i64 model_id (agw.js_conv = "str", api.js_conv = "true") // 不传=全部会话(跨模型);传则按绑定模型过滤
}

struct ListConversationsResponse {
    1: required i32 code
    2: required string msg
    3: required list<ConversationInfo> data
}

struct CreateConversationRequest {
    1: required i64 model_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional string name // 可空,默认「新对话」;前端通常取首条消息前 20 字
}

struct CreateConversationResponse {
    1: required i32 code
    2: required string msg
    3: required ConversationInfo data
}

struct DeleteConversationRequest {
    1: required i64 conversation_id (agw.js_conv = "str", api.js_conv = "true")
}

struct DeleteConversationResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

// ============ Message ============

// 消息全量视图(前端 ConversationMessage / ConversationMessageInfo 均为其子集,可直接接收)
struct MessageInfo {
    1: required i64 message_id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 conversation_id (agw.js_conv = "str", api.js_conv = "true")
    3: required i64 run_id (agw.js_conv = "str", api.js_conv = "true") // 手动追加的消息为 0(不属于任何 run)
    4: required string role // user / assistant / system
    5: required string content_type // text
    6: required string content
    7: optional string reasoning_content // 思考过程(assistant 可选)
    8: required i16 status // 1-available 5-failed 6-streaming 7-pending
    9: required i64 created_at // unix milliseconds
}

struct ListMessagesRequest {
    1: required i64 conversation_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional i32 limit // 不传由后端兜底(默认 100),按 created_at 升序
}

struct ListMessagesResponse {
    1: required i32 code
    2: required string msg
    3: required list<MessageInfo> data
}

// 追加一条消息:用户消息 / 助手最终稿各调一次(SSE 流式链路不经过这里)
struct AppendMessageRequest {
    1: required i64 conversation_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string role // 仅允许 user / assistant;system 由内部链路写入
    3: required string content
}

struct AppendMessageResponse {
    1: required i32 code
    2: required string msg
    3: required MessageInfo data
}

struct ClearHistoryRequest {
    1: required i64 conversation_id (agw.js_conv = "str", api.js_conv = "true")
}
struct ClearHistoryResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

struct UpdateConversationModelRequest {
    1: required i64 conversation_id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 model_id (agw.js_conv = "str", api.js_conv = "true")
}

struct UpdateConversationModelResponse {
    1: required i32 code
    2: required string msg
    3: required ConversationInfo data
}

// trajectory
struct TrajectoryMessage {
    1: required i64 message_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string role // user / assistant
    3: required string content
    4: optional string reasoning_content // 思考过程(assistant 可选)
    5: required i64 created_at // unix milliseconds
}

struct TrajectoryRun {
    1: required i64 run_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string status // created / in_progress / completed / failed
    3: required i64 model_id (agw.js_conv = "str", api.js_conv = "true")
    4: required string model_name // run 时使用的模型名(join model_info)
    5: optional string provider_name // 供应商显示名
    6: optional i64 context_window
    7: optional i64 max_output_tokens
    8: required i64 created_at // 请求发起时刻(ms):run_record 落库时间
    9: required i64 first_token_at// 首 token 时刻(ms);0=未收到(失败/未上报)
    10: required i64 completed_at // 完成时刻(ms);0=未完成
    11: required i64 failed_at // 失败时刻(ms);0=未失败
    12: optional string last_error // 失败原因
    13: optional i64 input_tokens// 0 或未上报时前端显示「未报告」
    14: optional i64 output_tokens
    15: required list<TrajectoryMessage> messages // 本轮消息,时间正序
    16: optional i32 history_count
    17: optional i32 history_rounds
    18: optional string model_name_snapshot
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

// debug chat
struct DebugMessage {
    1: required i64 message_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string role            // user / assistant
    3: required string content
    4: optional string reasoning_content
    5: required i64 created_at         // unix milliseconds
}

struct DebugSessionData {
    1: required i64 conversation_id (agw.js_conv = "str", api.js_conv = "true")  // 无会话时为 "0"
    2: required list<DebugMessage> messages  // 按时间正序,默认最多 100 条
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
    ListConversationsResponse ListConversations(1: ListConversationsRequest request) (api.get = "/api/conversation/list")

    CreateConversationResponse CreateConversation(1: CreateConversationRequest request) (api.post = "/api/conversation/create")

    DeleteConversationResponse DeleteConversation(1: DeleteConversationRequest request) (api.post = "/api/conversation/delete")

    ListMessagesResponse ListMessages(1: ListMessagesRequest request) (api.get = "/api/conversation/messages")

    AppendMessageResponse AppendMessage(1: AppendMessageRequest request) (api.post = "/api/conversation/message/append")

    ClearHistoryResponse ClearHistory(1: ClearHistoryRequest request) (api.post = "/api/conversation/clear_history")

    UpdateConversationModelResponse UpdateConversationModel(1: UpdateConversationModelRequest request) (api.post = "/api/conversation/update_model")

    ListTrajectoryResponse ListTrajectory(1: ListTrajectoryRequest request) (api.get = "/api/conversation/trajectory")

    DebugSessionResponse GetDebugSession(1: DebugSessionRequest request) (api.get = "/api/conversation/debug_session")
}
