namespace go chat

struct StreamChatRequest {
    1: optional i64 conversation_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string content
    3: optional i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
    4: optional bool draft_mode // true = 调试读草稿(默认) false = 线上读已发布版本
    5: optional i64 version_id (agw.js_conv = "str", api.js_conv = "true") // 指定 single_agent_version.id 跑（评测用）；0=按 draft_mode 解析
}

// SSE 场景下响应不走 JSON 壳;生成代码仅承担绑定与路由,流式部分由 handler 手写。
// Data 字段仅在 IDL 校验层需要占位,实际不会被序列化输出。
struct StreamChatResponse {
    1: required i32 code
    2: required string msg
}

service ChatService {
    StreamChatResponse StreamChat(1: StreamChatRequest request) (api.post = "/api/chat/stream")
}