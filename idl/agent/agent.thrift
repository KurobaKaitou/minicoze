namespace go agent

// Agent(智能体)领域 API —— 阶段 4:single agent 草稿态
//
// 约定(与 passport / model / conversation 完全一致):
//   * 所有 i64 ID 在 JSON 边界字符串化(agw.js_conv = "str", api.js_conv = "true"),避免 JS 精度丢失
//   * creator_id 一律不出现在请求体,应用层从 session 取(ctxutil.MustGetUIDFromCtx)
//   * 响应统一 { code, msg, data } 壳,code=0 成功
//   * 时间戳为 unix milliseconds,不做字符串化(前端按 number 接收)
//
// 范围说明(重要):
//   * 本文件覆盖「草稿态 CRUD + 发布/版本流」,阶段编号见仓库根 ROADMAP.md
//   * 发布/版本流(阶段 4 收尾):draft 是唯一可编辑态,发布时全量快照为 version,
//     publish 记录「某版本在某渠道上的发布」。运行时只认 version,调试才碰 draft
//   * plugin.go / knowledge / workflow / database_config 目前尚无内部结构约定
//     (阶段 5/6/7/8 落地),故以 JSON 字符串原样透传,后端不解析、不校验其内部结构

// 空响应数据,保持统一的 { code, msg, data } 响应结构
struct EmptyData {
}

// ============ 复合结构 ============

// 模型配置(对应 single_agent_draft.model_info jsonb)
struct ModelInfo {
    1: optional string model_id     // 关联模型 ID(字符串化;指向 model_instance)
    2: optional double temperature
    3: optional double top_p
    4: optional i64 max_tokens      // 最大回复长度
    5: optional i64 context_rounds  // 携带的历史消息轮数
}

// 开场配置(对应 single_agent_draft.onboarding_info jsonb)
struct OnboardingInfo {
    1: optional string opening_statement     // 开场白
    2: optional list<string> suggested_questions  // 建议问题
}

// ============ Agent Draft ============

// 智能体草稿全量视图(前端 Bot 的等价物)
struct AgentDraftInfo {
    1: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true") // 稳定寻址 ID(IDGen 生成,不随草稿行 id 变化)
    2: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    3: required string name
    4: required string description
    5: required string icon_uri      // 当前用 emoji 承载,后续可换对象存储 URL
    6: required ModelInfo model_info
    7: required string prompt        // 人设与回复逻辑(纯文本;变量系统阶段 10 引入时再迁移为模板)
    8: required OnboardingInfo onboarding_info
    9: required string plugin        // jsonb 原样透传(阶段 5)
    10: required string knowledge    // jsonb 原样透传(阶段 6)
    11: required string workflow     // jsonb 原样透传(阶段 8)
    12: required string database_config // jsonb 原样透传(阶段 7)
    13: required i16 bot_mode        // 0-single agent 2-chatflow
    14: required i64 created_at      // unix milliseconds
    15: required i64 updated_at      // unix milliseconds
    16: required string shortcut_command // jsonb 原样透传(阶段 6.5:快捷指令)
}

// 创建草稿(只收创建期确定的字段;其余走 UpdateDraft 增量补齐)
struct CreateAgentDraftRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string name
    3: optional string description
    4: optional string icon_uri
    5: optional ModelInfo model_info
    6: optional string prompt
}

struct CreateAgentDraftResponse {
    1: required i32 code
    2: required string msg
    3: required AgentDraftInfo data
}

// 查询单个草稿(仅创建者本人可读;非本人或不存在统一按 not found 处理)
struct GetAgentDraftRequest {
    1: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
}

struct GetAgentDraftResponse {
    1: required i32 code
    2: required string msg
    3: required AgentDraftInfo data
}

// 按空间查询草稿列表
// 注意:creator_id 由应用层从 session 注入做过滤,请求体不带(见 §约定)
struct ListAgentDraftsRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
}

struct ListAgentDraftsResponse {
    1: required i32 code
    2: required string msg
    3: required list<AgentDraftInfo> data
}

// 增量更新草稿:字段全部 optional,未传即不更新(对齐 domain UpdateDraftParams)
// bot_mode 不在可改字段内(由创建时决定)
struct UpdateAgentDraftRequest {
    1: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional string name
    3: optional string description
    4: optional string icon_uri
    5: optional ModelInfo model_info
    6: optional string prompt
    7: optional OnboardingInfo onboarding_info
    8: optional string plugin
    9: optional string knowledge
    10: optional string workflow
    11: optional string database_config
    12: optional string shortcut_command // jsonb 原样透传(阶段 6.5:快捷指令)
}

struct UpdateAgentDraftResponse {
    1: required i32 code
    2: required string msg
    3: required AgentDraftInfo data
}

// 删除草稿(软删:写 deleted_at 毫秒,不物理删除)
struct DeleteAgentDraftRequest {
    1: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
}

struct DeleteAgentDraftResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

// ============ Publish / Version(阶段 4 收尾) ============
//
// 三态发布模型:
//   draft   唯一可编辑态(AgentDraftInfo),编排页读写它
//   version 发布时把 draft 全量快照 + 分配版本号,不可变
//   publish 某版本在某渠道(connector)上的发布记录
//
// 运行时只认 version,调试才碰 draft。

// 版本快照的元信息(不含各 jsonb 配置的完整内容,列表场景够用)
struct AgentVersionInfo {
    1: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string version      // 版本号(时间戳序列,发布时生成)
    3: required i64 created_at      // unix milliseconds
}

// 发布:把当前 draft 冻结为 version,并在指定渠道上记录一次发布
struct PublishAgentRequest {
    1: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional list<string> connectors // 发布渠道;不传默认 ["api"]
    3: optional string version_desc        // 版本说明
}

struct PublishAgentResponse {
    1: required i32 code
    2: required string msg
    3: required AgentVersionInfo data      // 本次生成的版本
}

// 查询发布历史(按发布时间倒序)
struct ListAgentPublishHistoryRequest {
    1: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
}

struct AgentPublishInfo {
    1: required string version      // 版本号
    2: required list<string> connectors // 该次发布的渠道
    3: optional string version_desc
    4: required i64 published_at    // unix milliseconds
}

struct ListAgentPublishHistoryResponse {
    1: required i32 code
    2: required string msg
    3: required list<AgentPublishInfo> data
}

service AgentService {
    // ---- draft ----
    CreateAgentDraftResponse CreateDraft(1: CreateAgentDraftRequest request) (api.post = "/api/agent/create")

    GetAgentDraftResponse GetDraft(1: GetAgentDraftRequest request) (api.get = "/api/agent/detail")

    ListAgentDraftsResponse ListDrafts(1: ListAgentDraftsRequest request) (api.get = "/api/agent/list")

    UpdateAgentDraftResponse UpdateDraft(1: UpdateAgentDraftRequest request) (api.post = "/api/agent/update")

    DeleteAgentDraftResponse DeleteDraft(1: DeleteAgentDraftRequest request) (api.post = "/api/agent/delete")

    // ---- publish / version ----
    PublishAgentResponse Publish(1: PublishAgentRequest request) (api.post = "/api/agent/publish")

    ListAgentPublishHistoryResponse ListPublishHistory(1: ListAgentPublishHistoryRequest request) (api.get = "/api/agent/publish_history")
}
