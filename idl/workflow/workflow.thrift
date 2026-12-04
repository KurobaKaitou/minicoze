namespace go workflow

// ============================================================
// 阶段 9 · M1a：工作流三态 + commit 快照 + 引用关系
//
//   * 画布 = 整张图一个 JSON 文本（schema_json），不做结构化 thrift：
//     节点类型阶段 9 M3 还要扩（LLM / 代码 / HTTP / 知识检索 / 条件），
//     每加一种节点就改 IDL 会拖慢节奏；前端按 TS 联合类型解析同一份 JSON。
//   * 版本冗余整份画布（对齐 single_agent_version），commit_id 只做溯源；
//     发布态不设 status 位，由 latest_version 的空 / 非空表示。
//   * 执行追踪（workflow_execution / node_execution）与试运行留到 M1b / M5。
//   * 所有暴露给前端的 i64 按项目约定 (agw.js_conv = "str", api.js_conv = "true")
//   * 响应统一 {code, msg, data} 壳（全仓约定，前端 http 层解壳）；删除类无 data
//   * required/optional 对齐 DDL 可空性（13-workflow.sql）：not null 列一律 required，
//     仅真可空的 text 列（description）与请求侧「客户端可不传」字段为 optional
// ============================================================

// 工作流元信息
struct WorkflowMeta {
    1: required i64 id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    3: required i64 creator_id (agw.js_conv = "str", api.js_conv = "true")
    4: required string name
    5: optional string description          // DDL: text 可空
    6: required string icon_uri
    8: required string latest_version       // '' = 从未发布（DDL not null default ''）
    9: required i64 created_at
    10: required i64 updated_at
}

// 工作区（可变）：一个工作流一行
struct WorkflowDraft {
    1: required i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 commit_id (agw.js_conv = "str", api.js_conv = "true")  // 最近一次保存对应的快照
    3: required string schema_json          // 整张图
    4: required i64 created_at
    5: required i64 updated_at
}

// 不可变快照（类 git commit；表无 deleted_at，永不更新）
struct WorkflowSnapshot {
    1: required i64 id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
    3: required i64 commit_id (agw.js_conv = "str", api.js_conv = "true")
    4: required i64 base_commit_id (agw.js_conv = "str", api.js_conv = "true") // 0 = 首个提交
    5: required string schema_json
    6: required string message
    7: required i32 kind                    // 1 保存 2 试运行 3 发布
    8: required i64 creator_id (agw.js_conv = "str", api.js_conv = "true")
    9: required i64 created_at
}

// 已发布版本
struct WorkflowVersion {
    1: required i64 id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
    3: required string version              // v1 / v2 …
    4: required i64 commit_id (agw.js_conv = "str", api.js_conv = "true")
    5: optional string description          // DDL: text 可空
    6: required i64 creator_id (agw.js_conv = "str", api.js_conv = "true")
    7: required i64 created_at
    8: required string schema_json          // 发布时的画布全文（与 single_agent_version 对齐）
}

// ---------------- 工作流 CRUD ----------------

struct CreateWorkflowRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string name
    3: optional string description
    4: optional string icon_uri
}

struct CreateWorkflowResponse {
    1: required i32 code
    2: required string msg
    3: required WorkflowMeta data
}

struct GetWorkflowRequest {
    1: required i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
}

struct WorkflowDetail {
    1: required WorkflowMeta meta
    2: required WorkflowDraft draft
}

struct GetWorkflowResponse {
    1: required i32 code
    2: required string msg
    3: required WorkflowDetail data
}

struct ListWorkflowsRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional string keyword
    3: optional i32 page          // 从 1 开始,默认 1
    4: optional i32 size          // 默认 20
}

struct WorkflowListData {
    1: required list<WorkflowMeta> items
    2: required i64 total
}

struct ListWorkflowsResponse {
    1: required i32 code
    2: required string msg
    3: required WorkflowListData data
}

struct DeleteWorkflowRequest {
    1: required i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
}

struct DeleteWorkflowResponse {
    1: required i32 code
    2: required string msg
}

// ---------------- 草稿 / 快照 / 发布 ----------------

// 保存草稿：写 schema_json 并追加一条 kind=1 的快照，返回新 commit_id
struct SaveDraftRequest {
    1: required i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string schema_json
    3: optional string message
    4: optional i64 base_commit_id (agw.js_conv = "str", api.js_conv = "true") // 乐观锁；与当前不一致则冲突
}

struct SaveDraftData {
    1: required i64 commit_id (agw.js_conv = "str", api.js_conv = "true")
}

struct SaveDraftResponse {
    1: required i32 code
    2: required string msg
    3: required SaveDraftData data
}

// 发布：以某个 commit 为内容生成 v{n}；commit_id 缺省则先落一条 kind=3 快照
struct PublishWorkflowRequest {
    1: required i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional i64 commit_id (agw.js_conv = "str", api.js_conv = "true")
    3: optional string description
}

struct PublishWorkflowData {
    1: required WorkflowVersion version
    2: required i64 commit_id (agw.js_conv = "str", api.js_conv = "true")
}

struct PublishWorkflowResponse {
    1: required i32 code
    2: required string msg
    3: required PublishWorkflowData data
}

struct ListVersionsRequest {
    1: required i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
}

struct ListVersionsResponse {
    1: required i32 code
    2: required string msg
    3: required list<WorkflowVersion> data
}

struct ListSnapshotsRequest {
    1: required i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional i32 limit
}

struct ListSnapshotsResponse {
    1: required i32 code
    2: required string msg
    3: required list<WorkflowSnapshot> data
}
// ---------------- 试运行 / 执行追踪（M1b + M2）----------------
//
// status 与库里一致（两张表都是 0 起始，见 docker/init/14-workflow-execution.sql）：
// workflow_execution 0 running / 1 success / 2 failed / 3 cancelled；
// node_execution 0 running / 1 success / 2 failed / 3 skipped（executor 侧是字符串，落库时映射）。
// 注意：这是全仓唯一 0 起始的状态枚举（历史原因），新表不要仿效。

// 一次执行
struct WorkflowExecution {
    1: required i64 id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
    3: required i64 commit_id (agw.js_conv = "str", api.js_conv = "true") // 执行的是哪份不可变快照
    4: required i32 kind             // 1 试运行 2 正式 3 评测
    5: required i32 status
    6: required string input_json
    7: required string output_json
    8: optional string error         // DDL: text 可空
    9: required i64 creator_id (agw.js_conv = "str", api.js_conv = "true")
    10: required i64 started_at
    11: required i64 finished_at
}

// 单个节点的执行记录
struct NodeExecution {
    1: required i64 id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 execution_id (agw.js_conv = "str", api.js_conv = "true")
    3: required string node_id
    4: required string node_type
    5: required i32 seq              // 时间线排序键（= 编译期拓扑序下标）
    6: required i32 status
    7: required string input_json
    8: required string output_json
    9: optional string error
    10: required i64 prompt_tokens
    11: required i64 completion_tokens
    12: required i64 cost
    13: required i64 started_at
    14: required i64 finished_at
}

// 试运行：commit_id 缺省 = 用当前草稿最近一次保存的快照
struct RunWorkflowRequest {
    1: required i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional i64 commit_id (agw.js_conv = "str", api.js_conv = "true")
    3: optional string input_json    // 调试入参（"{}" 表示空）
}

struct RunWorkflowData {
    1: required WorkflowExecution execution
    2: required string output_json
    3: required i32 node_total       // = 画布节点数
    4: required i32 node_skipped     // 分支没走到的节点数
}

struct RunWorkflowResponse {
    1: required i32 code
    2: required string msg
    3: required RunWorkflowData data
}

struct GetExecutionRequest {
    1: required i64 execution_id (agw.js_conv = "str", api.js_conv = "true")
}

struct ExecutionDetail {
    1: required WorkflowExecution execution
    2: required list<NodeExecution> nodes // 按 seq 升序
}

struct GetExecutionResponse {
    1: required i32 code
    2: required string msg
    3: required ExecutionDetail data
}

// ---------------- 节点级 trace（M4）----------------
// 一个画布节点一条 node span（用 trace_span.execution_id 定位），按 start_at 升序返回。
// 与 NodeExecution 的分工：node_execution 记「结果」（status / output / error），
// node span 记「耗时切片」（start / end / duration / tokens / meta）—— M4 的执行时间线读这个。
// 约定：trace_span 的 run_id 与 execution_id 互斥，workflow 侧 run_id 恒为 0。

struct NodeSpan {
    1: required i64 id (agw.js_conv = "str", api.js_conv = "true")
    2: required string node_id
    3: required string span_type        // 目前恒为 node（llm 等子 span 是后续扩展，用 parent_span_id 挂）
    4: required string name             // = node_id
    5: required string status           // ok / error / degraded
    6: required i64 start_at
    7: required i64 end_at
    8: required i64 duration_ms
    9: required i64 prompt_tokens
    10: required i64 completion_tokens
    11: required string meta            // jsonb 文本：{node_type, seq, cost_ms, error}
    12: required i64 parent_span_id (agw.js_conv = "str", api.js_conv = "true") // 0 = 节点自己的 span；非 0 = 挂在某个 node span 下
}

struct ListExecutionSpansRequest {
    1: required i64 execution_id (agw.js_conv = "str", api.js_conv = "true")
}

struct ExecutionSpanData {
    1: required i64 execution_id (agw.js_conv = "str", api.js_conv = "true")
    2: required list<NodeSpan> spans   // 按 start_at 升序
}

struct ListExecutionSpansResponse {
    1: required i32 code
    2: required string msg
    3: required ExecutionSpanData data
}

struct CancelExecutionRequest {
    1: required i64 execution_id (agw.js_conv = "str", api.js_conv = "true")
}

struct CancelExecutionResponse {
    1: required i32 code
    2: required string msg
}

struct StreamExecutionRequest {
    1: required i64 execution_id (agw.js_conv = "str", api.js_conv = "true")
}

struct StreamExecutionResponse {
    1: required i32 code
    2: required string msg
}

service WorkflowService {
    CreateWorkflowResponse CreateWorkflow(1: CreateWorkflowRequest request) (api.post = "/api/workflow/create")
    GetWorkflowResponse GetWorkflow(1: GetWorkflowRequest request) (api.get = "/api/workflow/get")
    ListWorkflowsResponse ListWorkflows(1: ListWorkflowsRequest request) (api.get = "/api/workflow/list")
    DeleteWorkflowResponse DeleteWorkflow(1: DeleteWorkflowRequest request) (api.post = "/api/workflow/delete")

    SaveDraftResponse SaveDraft(1: SaveDraftRequest request) (api.post = "/api/workflow/draft/save")
    PublishWorkflowResponse PublishWorkflow(1: PublishWorkflowRequest request) (api.post = "/api/workflow/publish")
    ListVersionsResponse ListVersions(1: ListVersionsRequest request) (api.get = "/api/workflow/version/list")
    ListSnapshotsResponse ListSnapshots(1: ListSnapshotsRequest request) (api.get = "/api/workflow/snapshot/list")

    RunWorkflowResponse RunWorkflow(1: RunWorkflowRequest request) (api.post = "/api/workflow/run")
    GetExecutionResponse GetExecution(1: GetExecutionRequest request) (api.get = "/api/workflow/execution/detail")
    ListExecutionSpansResponse ListExecutionSpans(1: ListExecutionSpansRequest request) (api.get = "/api/workflow/execution/spans")
    CancelExecutionResponse CancelExecution(1: CancelExecutionRequest request) (api.post = "/api/workflow/execution/cancel")

    StreamExecutionResponse StreamExecution(1: StreamExecutionRequest request) (api.get = "/api/workflow/execution/stream")
}
