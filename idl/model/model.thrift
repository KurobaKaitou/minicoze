include "../pricing/pricing.thrift"
namespace go model

// ============ 公共 ============

// 空响应数据,保持统一的 { code, msg, data } 响应结构
struct EmptyData {
}

// ============ 枚举约定(仅注释,线上传数值) ============
// protocol:      "openai" | "ollama"
// api_protocol:  "openai-completions" | "openai-responses"
// type:          0-LLM 1-TextEmbedding 2-Rerank
// source:        1-synced(供应商同步) 2-manual(手动录入)
// status:        1-enabled 2-disabled(与前端 ModelStatus 及 DDL 注释对齐)

// ============ Provider ============

// 供应商信息(出参;api_key 只回脱敏形式)
struct ModelProviderInfo {
    1: required i64 provider_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string name
    3: required string protocol
    4: required string api_protocol
    5: required string base_url
    6: required string api_key_masked // 脱敏展示,如 sk-***abcd;明文只在创建/更新时写入
    7: required i32 status
    8: required i64 created_at // unix milliseconds
    9: required i64 updated_at // unix milliseconds
}

// 创建供应商入参
struct CreateModelProviderRequest {
    1: required string name
    2: required string protocol // openai / ollama
    3: required string api_protocol // openai-completions / openai-responses
    4: required string base_url
    5: optional string api_key
}

struct CreateModelProviderResponse {
    1: required i32 code
    2: required string msg
    3: required ModelProviderInfo data
}

// 更新供应商入参(全部可选,未传不更新;传了 api_key 则更新凭据)
struct UpdateModelProviderRequest {
    1: required i64 provider_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional string name
    3: optional string protocol
    4: optional string api_protocol
    5: optional string base_url
    6: optional string api_key
}

struct UpdateModelProviderResponse {
    1: required i32 code
    2: required string msg
    3: required ModelProviderInfo data
}

// 启用/停用供应商
struct ToggleModelProviderRequest {
    1: required i64 provider_id (agw.js_conv = "str", api.js_conv = "true")
    2: required bool enabled
}

struct ToggleModelProviderResponse {
    1: required i32 code
    2: required string msg
    3: required ModelProviderInfo data
}

// 删除供应商(级联删除其下模型)
struct DeleteModelProviderRequest {
    1: required i64 provider_id (agw.js_conv = "str", api.js_conv = "true")
}

struct DeleteModelProviderResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

// 从供应商远端拉取模型列表并 upsert(provider_id + name 去重)
struct SyncModelProviderRequest {
    1: required i64 provider_id (agw.js_conv = "str", api.js_conv = "true")
}

struct ModelSyncResult {
    1: required i32 added
    2: required i32 updated
}

struct SyncModelProviderResponse {
    1: required i32 code
    2: required string msg
    3: required ModelSyncResult data
}

struct ListModelProvidersRequest {
}

struct ListModelProvidersResponse {
    1: required i32 code
    2: required string msg
    3: required list<ModelProviderInfo> data
}

// ============ Model ============

// 模型能力开关
struct ModelCapability {
    1: optional bool function_call
    2: optional bool json_output
    3: optional bool multi_modal
    4: optional bool image_understanding
}

// 可调参数元数据(temperature / top_p / max_tokens ...)
struct ModelParameterMeta {
    1: required string name
    2: optional string label
    3: required string type // float / int / bool
    4: optional double min
    5: optional double max
    6: optional double default_val (go.tag = 'json:"default,omitempty"') // 前端字段名为 default
}

// 模型信息(出参;列表接口 join 供应商名)
struct ModelInfo {
    1: required i64 model_id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 provider_id (agw.js_conv = "str", api.js_conv = "true")
    3: optional string provider_name // 列表接口 join 回的供应商显示名
    4: required string name // API 调用名,如 deepseek-chat;provider 内唯一,不可改
    5: required string display_name
    6: required i16 type // 0-LLM 1-TextEmbedding 2-Rerank
    7: required i64 context_window // 上下文上限 tokens,0=未知(模型事实属性)
    8: required i64 max_output_tokens // 单次输出上限 tokens,0=未知
    9: required ModelCapability capability
    10: required list<ModelParameterMeta> parameters
    11: required i16 source // 1-synced 2-manual
    12: required i32 status // 1-enabled 2-disabled
    13: required i64 created_at // unix milliseconds
    14: required i64 updated_at // unix milliseconds
    15: optional pricing.ModelPricing pricing // 每 1M token 单价 jsonb;空=未定价
}

// 手动录入模型(source=manual;parameters 由后端按类型填默认元数据)
struct CreateModelRequest {
    1: required i64 provider_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string name
    3: optional string display_name
    4: optional i16 type
    5: optional i64 context_window
    6: optional i64 max_output_tokens
    7: optional ModelCapability capability
}

struct CreateModelResponse {
    1: required i32 code
    2: required string msg
    3: required ModelInfo data
}

// 更新模型(name/provider_id 不可改;其余可选,未传不更新)
struct UpdateModelRequest {
    1: required i64 model_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional string display_name
    3: optional i16 type
    4: optional i64 context_window
    5: optional i64 max_output_tokens
    6: optional ModelCapability capability
    7: optional pricing.ModelPricing pricing // 每 1M token 单价({"currency","input_per_1m","output_per_1m"});空=未定价
}

struct UpdateModelResponse {
    1: required i32 code
    2: required string msg
    3: required ModelInfo data
}

// 启用/停用模型
struct ToggleModelRequest {
    1: required i64 model_id (agw.js_conv = "str", api.js_conv = "true")
    2: required bool enabled
}

struct ToggleModelResponse {
    1: required i32 code
    2: required string msg
    3: required ModelInfo data
}

// 删除模型
struct DeleteModelRequest {
    1: required i64 model_id (agw.js_conv = "str", api.js_conv = "true")
}

struct DeleteModelResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

struct ListModelsRequest {
}

struct ListModelsResponse {
    1: required i32 code
    2: required string msg
    3: required list<ModelInfo> data
}

service ModelService {
    // ---- provider ----
    ListModelProvidersResponse ListModelProviders(1: ListModelProvidersRequest request) (api.get = "/api/model_provider/list")

    CreateModelProviderResponse CreateModelProvider(1: CreateModelProviderRequest request) (api.post = "/api/model_provider/create")

    UpdateModelProviderResponse UpdateModelProvider(1: UpdateModelProviderRequest request) (api.post = "/api/model_provider/update")

    ToggleModelProviderResponse ToggleModelProvider(1: ToggleModelProviderRequest request) (api.post = "/api/model_provider/toggle")

    DeleteModelProviderResponse DeleteModelProvider(1: DeleteModelProviderRequest request) (api.post = "/api/model_provider/delete")

    SyncModelProviderResponse SyncModels(1: SyncModelProviderRequest request) (api.post = "/api/model_provider/sync")

    // ---- model ----
    ListModelsResponse ListModels(1: ListModelsRequest request) (api.get = "/api/model/list")

    CreateModelResponse CreateModel(1: CreateModelRequest request) (api.post = "/api/model/create")

    UpdateModelResponse UpdateModel(1: UpdateModelRequest request) (api.post = "/api/model/update")

    ToggleModelResponse ToggleModel(1: ToggleModelRequest request) (api.post = "/api/model/toggle")

    DeleteModelResponse DeleteModel(1: DeleteModelRequest request) (api.post = "/api/model/delete")
}
