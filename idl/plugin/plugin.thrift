namespace go plugin

// ============================================================
// ID 契约(本域与其它域有一处不同,改字段前务必先读这段)
//
//   * plugin_id / tool_id:PostgreSQL IDENTITY(从 1 开始),恒落在 JS 安全整数内,
//     故【不字符串化】,JSON 边界直接给 number
//   * space_id:雪花号(如 7686555803318222848),【超过】JS 安全整数 9007199254740991,
//     故必须字符串化 —— 漏了 js_conv 会让前端把它当数字解析,精度丢失后
//     再回传就查询不到;而且 passport 域的 SpaceInfo 出参是字符串,
//     前端会把字符串原样传进来,后端若按 int64 反序列化会直接 bind 失败
//   * 若将来 plugin_id 改为分布式发号,必须同时把前端契约改成 string
// ============================================================

struct EmptyData {

}

struct PluginAuthInfo {
    1: required string type
    2: optional string key_masked
}

struct ToolParam {
    1: required string name
    2: required string in
    3: required string type
    4: required bool required
    5: optional string description
}

struct PluginToolInfo {
    1: required i64 tool_id
    2: required i64 plugin_id
    3: required string name
    4: required string description
    5: required string params
    6: required string method
    7: required string sub_url
    8: optional list<ToolParam> schema
}

struct PluginToolSummary {
    1: required i64 tool_id
    2: required i64 plugin_id
    3: required string name
    4: required string description
    5: required string params
    6: required string method
    7: required string sub_url
}

struct PluginInfo {
    1: required i64 plugin_id
    2: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    3: required string name
    4: required string description
    5: required string icon_uri
    6: required string source
    7: required string base_url
    8: required string spec
    9: required list<PluginToolInfo> tools
    10: required PluginAuthInfo auth
    11: required i64 created_at
    12: required i64 updated_at
}

struct PluginSummaryInfo {
    1: required i64 plugin_id
    2: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    3: required string name
    4: required string description
    5: required string icon_uri
    6: required string source
    7: required string base_url
    8: required list<PluginToolSummary> tools
    9: required PluginAuthInfo auth
    10: required i64 created_at
    11: required i64 updated_at
}

struct CreatePluginRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string name
    3: optional string description
    4: optional string icon_uri
    5: required string source
    6: optional string spec
}

struct CreatePluginResponse {
    1: required i32 code
    2: required string msg
    3: required PluginInfo data
}

struct GetPluginRequest {
    1: required i64 plugin_id
}

struct GetPluginResponse {
    1: required i32 code
    2: required string msg
    3: required PluginInfo data
}

struct ListPluginsRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
}

struct ListPluginsResponse {
    1: required i32 code
    2: required string msg
    3: required list<PluginSummaryInfo> data
}

struct UpdatePluginRequest {
    1: required i64 plugin_id
    2: optional string name
    3: optional string description
    4: optional string icon_uri
}

struct UpdatePluginResponse {
    1: required i32 code
    2: required string msg
    3: required PluginInfo data
}

struct UpdatePluginAuthRequest {
    1: required i64 plugin_id
    2: required string type
    3: optional string api_key
}

struct UpdatePluginAuthResponse {
    1: required i32 code
    2: required string msg
    3: required PluginInfo data
}

struct ReimportPluginRequest {
    1: required i64 plugin_id
    2: required string spec
}

struct ReimportPluginResponse {
    1: required i32 code
    2: required string msg
    3: required PluginInfo data
}

struct DeletePluginRequest {
    1: required i64  plugin_id
}

struct DeletePluginResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

struct AIGeneratePluginRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string description
}

struct AIGeneratePluginResponse {
    1: required i32 code
    2: required string msg
    3: required PluginInfo data
}

struct DebugRequestInfo {
    1: required string method
    2: required string url
    3: optional map<string, string> headers
    4: optional string body
}

struct ToolDebugInfo {
    1: required i32 status
    2: required i64 cost_ms
    3: required DebugRequestInfo request
    4: required string response
    5: optional string error
}

struct DebugToolRequest {
    1: required i64 plugin_id
    2: required i64 tool_id
    3: optional string input
}

struct DebugToolResponse {
    1: required i32 code
    2: required string msg
    3: required ToolDebugInfo data
}

service PluginService {
    CreatePluginResponse CreatePlugin(1: CreatePluginRequest request) (api.post = "/api/plugin/create")

    GetPluginResponse GetPlugin(1: GetPluginRequest request) (api.get = "/api/plugin/detail")

    ListPluginsResponse ListPlugins(1: ListPluginsRequest request) (api.get = "/api/plugin/list")

    UpdatePluginResponse UpdatePlugin(1: UpdatePluginRequest request) (api.post = "/api/plugin/update")

    UpdatePluginAuthResponse UpdatePluginAuth(1: UpdatePluginAuthRequest request) (api.post = "/api/plugin/auth/update")

    ReimportPluginResponse ReimportPlugin(1: ReimportPluginRequest request) (api.post = "/api/plugin/spec/update")

    DeletePluginResponse DeletePlugin(1: DeletePluginRequest request) (api.post = "/api/plugin/delete")

    AIGeneratePluginResponse AIGeneratePlugin(1: AIGeneratePluginRequest request) (api.post = "/api/plugin/ai-generate")

    DebugToolResponse DebugTool(1: DebugToolRequest request) (api.post = "/api/plugin/tool/debug")
}