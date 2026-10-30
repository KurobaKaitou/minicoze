namespace go prompt

// ============================================================
// ID 契约（与 plugin / knowledge 域保持一致，改字段前先读这段）
//
//   * prompt_id:PostgreSQL IDENTITY(从 1 开始)，恒落在 JS 安全整数内，
//     故【不字符串化】，JSON 边界直接给 number（前端 update/delete 传的就是 number）
//   * space_id:雪花号(如 7686555803318222848)，【超过】JS 安全整数 9007199254740991，
//     故必须 js_conv 成 string —— 漏了它后端 bind 会直接报
//     mismatch type int64 with value string；反过来前端也会精度丢失查不到数据
//   * 前端 store 里的 space.space_id 运行时就是字符串（passport.SpaceInfo 用了 api.js_conv），
//     所以这里必须同样转字符串，两边才对得上
// ============================================================

struct EmptyData {

}

struct PromptInfo {
    1: required i64 prompt_id
    2: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    3: required string name
    4: required string description
    5: required string content        // 库里是 prompt_text，出参叫 content（对齐前端 Prompt 类型）
    6: required i64 created_at
    7: required i64 updated_at
}

struct ListPromptRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
}

struct ListPromptResponse {
    1: required i32 code
    2: required string msg
    3: required list<PromptInfo> data
}

struct CreatePromptRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string name
    3: optional string description
    4: required string content
}

struct CreatePromptResponse {
    1: required i32 code
    2: required string msg
    3: required PromptInfo data
}

struct UpdatePromptRequest {
    1: required i64 prompt_id
    2: optional string name
    3: optional string description
    4: optional string content
}

struct UpdatePromptResponse {
    1: required i32 code
    2: required string msg
    3: required PromptInfo data
}

struct DeletePromptRequest {
    1: required i64 prompt_id
}

struct DeletePromptResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

service PromptService {
    ListPromptResponse ListPrompt(1: ListPromptRequest request) (api.get = "/api/prompt/list")

    CreatePromptResponse CreatePrompt(1: CreatePromptRequest request) (api.post = "/api/prompt/create")

    UpdatePromptResponse UpdatePrompt(1: UpdatePromptRequest request) (api.post = "/api/prompt/update")

    DeletePromptResponse DeletePrompt(1: DeletePromptRequest request) (api.post = "/api/prompt/delete")
}
