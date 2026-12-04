namespace go eval

// ============================================================
// 阶段 8 · 评测体系 —— M1：数据集 / 用例 / 点踩转用例
//
//   * 数据集绑定一个 agent（用例期望是针对该智能体行为）
//   * 用例 = 输入 + 人读期望(expected) + 机器判分器(scorers)
//   * 判分器两档：规则（keyword / regex / json_schema）+ llm_judge（M3 落地）
//   * 所有 id 字段按项目约定 (agw.js_conv = "str", api.js_conv = "true")
// ============================================================

// 人读的期望：写给人看，也给 judge 当参考要点
struct EvalExpectation {
    1: optional list<string> keywords // 回答里必须出现
    2: optional list<string> must_not // 回答里禁止出现
    3: optional list<string> points   // 要点清单（judge rubric 可引用）
}

// 机器判分器：数组按顺序算，得分取各项加权平均（M3 实现）
struct EvalScorer {
    1: required string type                    // keyword | regex | json_schema | llm_judge
    2: optional list<string> all               // keyword：期望全部命中
    3: optional double min_ratio               // keyword：命中比例下限(0-1)，与 all 二选一
    4: optional string pattern                 // regex
    5: optional string schema                  // json_schema：JSON Schema 文本
    6: optional i64 model_id (agw.js_conv = "str", api.js_conv = "true") // llm_judge 的 judge 模型；0=用 run 默认
    7: optional i32 threshold                  // llm_judge 通过阈值 0-100
    8: optional string rubric                  // llm_judge 评分标准
}

struct EvalDataset {
    1: required i64 id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    3: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
    4: required string name
    5: optional string description
    6: optional i32 case_count // 列表接口回填
    7: required i64 created_at
    8: required i64 updated_at
    // ---- 阶段 8 · M5 检索层评测（缺省 = 1 对话评测，向后兼容）----
    9: optional i16 mode                                  // 1 = 对话评测（端到端） / 2 = 检索评测
    10: optional list<string> knowledge_ids (agw.js_conv = "str", api.js_conv = "true") // mode=2 时检索哪几个知识库
    11: optional EvalRetrievalConfig retrieval            // mode=2 的检索参数（随 run 冻结进 RunConfig）
    12: optional i16 target_type   // 1 = agent（缺省）/ 2 = workflow
    13: optional i64 workflow_id (agw.js_conv = "str", api.js_conv = "true") // target_type=2 时必填
}

struct EvalCase {
    1: required i64 id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 dataset_id (agw.js_conv = "str", api.js_conv = "true")
    3: required string input
    4: optional EvalExpectation expected
    5: optional list<EvalScorer> scorers
    6: optional i16 weight
    7: optional i16 source            // 1 = manual / 2 = feedback
    8: optional i64 source_message_id // 点踩转用例时来源消息
    9: optional bool enabled
    // 阶段 8 · M5：chunk 级分级相关标注（0 无关 / 1 相关 / 2 高度相关）；未标注 = 该用例不进检索指标分母
    12: optional list<EvalChunkLabel> labels
    10: required i64 created_at
    11: required i64 updated_at
}

// ---------------- 数据集 ----------------

struct ListEvalDatasetsRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional i64 agent_id (agw.js_conv = "str", api.js_conv = "true") // 不传 = 该空间全部
}

struct ListEvalDatasetsResponse {
    1: required i32 code
    2: required string msg
    3: required list<EvalDataset> data
}

struct CreateEvalDatasetRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
    3: required string name
    4: optional string description
    5: optional i16 mode                       // 1 对话评测（缺省）/ 2 检索评测；建库即定死，update 不支持改
    6: optional list<string> knowledge_ids (agw.js_conv = "str", api.js_conv = "true")  // mode=2 必填
    7: optional EvalRetrievalConfig retrieval  // mode=2 检索参数；缺省走后端内置（top_k=10 / k=5 / min_rerank=0.3）
    8: optional i16 target_type   // 1 = agent（缺省）/ 2 = workflow
    9: optional i64 workflow_id (agw.js_conv = "str", api.js_conv = "true")
}

struct CreateEvalDatasetResponse {
    1: required i32 code
    2: required string msg
    3: required EvalDataset data
}

struct UpdateEvalDatasetRequest {
    1: required i64 dataset_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional string name
    3: optional string description
}

struct UpdateEvalDatasetResponse {
    1: required i32 code
    2: required string msg
    3: required EvalDataset data
}

struct DeleteEvalDatasetRequest {
    1: required i64 dataset_id (agw.js_conv = "str", api.js_conv = "true")
}

struct DeleteEvalDatasetResponse {
    1: required i32 code
    2: required string msg
}

// ---------------- 用例 ----------------

struct ListEvalCasesRequest {
    1: required i64 dataset_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional bool enabled_only
}

struct ListEvalCasesResponse {
    1: required i32 code
    2: required string msg
    3: required list<EvalCase> data
}

struct CreateEvalCaseRequest {
    1: required i64 dataset_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string input
    3: optional EvalExpectation expected
    4: optional list<EvalScorer> scorers
    5: optional i16 weight
    6: optional list<EvalChunkLabel> labels
}

struct CreateEvalCaseResponse {
    1: required i32 code
    2: required string msg
    3: required EvalCase data
}

struct UpdateEvalCaseRequest {
    1: required i64 case_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional string input
    3: optional EvalExpectation expected
    4: optional list<EvalScorer> scorers
    5: optional i16 weight
    6: optional bool enabled
    7: optional list<EvalChunkLabel> labels
}

struct UpdateEvalCaseResponse {
    1: required i32 code
    2: required string msg
    3: required EvalCase data
}

struct DeleteEvalCaseRequest {
    1: required i64 case_id (agw.js_conv = "str", api.js_conv = "true")
}

struct DeleteEvalCaseResponse {
    1: required i32 code
    2: required string msg
}

// 点踩一条消息 -> 一键转用例：从该消息所属 run 取用户输入与模型回答，生成用例草稿
struct CreateCaseFromMessageRequest {
    1: required i64 message_id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 dataset_id (agw.js_conv = "str", api.js_conv = "true")
}

struct CreateCaseFromMessageResponse {
    1: required i32 code
    2: required string msg
    3: required EvalCase data
}

service EvalService {
    ListEvalDatasetsResponse ListEvalDatasets(1: ListEvalDatasetsRequest request) (api.get = "/api/eval/dataset/list")

    CreateEvalDatasetResponse CreateEvalDataset(1: CreateEvalDatasetRequest request) (api.post = "/api/eval/dataset/create")

    UpdateEvalDatasetResponse UpdateEvalDataset(1: UpdateEvalDatasetRequest request) (api.post = "/api/eval/dataset/update")

    DeleteEvalDatasetResponse DeleteEvalDataset(1: DeleteEvalDatasetRequest request) (api.post = "/api/eval/dataset/delete")

    ListEvalCasesResponse ListEvalCases(1: ListEvalCasesRequest request) (api.get = "/api/eval/case/list")

    CreateEvalCaseResponse CreateEvalCase(1: CreateEvalCaseRequest request) (api.post = "/api/eval/case/create")

    UpdateEvalCaseResponse UpdateEvalCase(1: UpdateEvalCaseRequest request) (api.post = "/api/eval/case/update")

    DeleteEvalCaseResponse DeleteEvalCase(1: DeleteEvalCaseRequest request) (api.post = "/api/eval/case/delete")

    CreateCaseFromMessageResponse CreateCaseFromMessage(1: CreateCaseFromMessageRequest request) (api.post = "/api/eval/case/from_message")
}

// ============================================================
// M2：执行器 —— 一次评测 = 数据集 × 一个不可变 version
//
//   * status: 1 pending / 2 running / 3 completed / 4 failed / 5 cancelled
//   * 聚合字段（case_total / case_passed / score_sum）完成时由执行器算好，
//     报告页直接读，不用前端再遍历 results
//   * eval_result.chat_run_id 指向 run_record.id：case 级下钻复用阶段 7 的 span 接口
// ============================================================

struct EvalRun {
    1: required i64 id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 dataset_id (agw.js_conv = "str", api.js_conv = "true")
    3: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
    4: required i64 version_id (agw.js_conv = "str", api.js_conv = "true")
    5: required string version
    6: required i16 status
    7: optional i64 judge_model_id (agw.js_conv = "str", api.js_conv = "true")
    8: optional i32 case_total
    9: optional i32 case_passed
    10: optional i32 score_sum
    11: optional double pass_rate // case_passed / case_total，完成时算好
    12: optional double avg_score // score_sum / case_total
    13: optional i64 started_at
    14: optional i64 completed_at
    15: optional string failed_reason
    16: required i64 created_at
    // ---- 阶段 8 · M5 检索评测：mode=1 时下列字段缺省 ----
    17: optional i16 mode            // 1 = 对话评测 / 2 = 检索评测
    18: optional i32 metric_k        // 指标截断 k（本 run 冻结值，默认 5）
    19: optional double hit_at_k     // 命中率：top-k 内命中至少一个相关 chunk 的用例占比
    20: optional double mrr_at_k     // mean(1 / 首个相关 chunk 名次)，未命中记 0
    21: optional double recall_at_k  // Σ命中相关 chunk / Σ标注相关 chunk
    22: optional double ndcg_at_k    // 分级增益 nDCG@k（0-1）
}

struct EvalResult {
    1: required i64 id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 run_id (agw.js_conv = "str", api.js_conv = "true")
    3: required i64 case_id (agw.js_conv = "str", api.js_conv = "true")
    4: optional string case_input // join eval_case 回填，报告直接显示
    5: required i16 status        // 1 passed / 2 failed / 3 error / 4 skipped
    6: required i16 score         // 0-100
    7: optional string reason     // 命中情况 / judge 理由
    8: optional string output     // 被测智能体的回答
    9: optional i64 chat_run_id (agw.js_conv = "str", api.js_conv = "true")
    10: optional i64 latency_ms
    11: optional i64 cost         // 微美元（含 judge 成本）
    12: required i64 created_at
    // ---- 阶段 8 · M5 检索评测：mode=1 时下列字段缺省 ----
    13: optional i16 hit_rank                              // 首个相关 chunk 的名次；0 = 未命中
    14: optional double ndcg                               // 该用例的 nDCG@k（0-1）
    15: optional list<EvalRetrievalHit> retrieved          // top-k 命中（含标注相关度，用于下钻）
    16: optional i32 recall_hits                           // 本用例命中的相关 chunk 数
    17: optional i32 recall_total                          // 本用例标注的相关 chunk 数
    18: optional i64 workflow_execution_id (agw.js_conv = "str", api.js_conv = "true") // 目标是 workflow 时用于下钻
}

struct EvalRunDetail {
    1: required EvalRun run
    2: required list<EvalResult> results
}

// ---------------- 执行 ----------------

struct CreateEvalRunRequest {
    1: required i64 dataset_id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 version_id (agw.js_conv = "str", api.js_conv = "true")
    3: optional i64 judge_model_id (agw.js_conv = "str", api.js_conv = "true") // 0 = 用例里各自指定
}

struct CreateEvalRunResponse {
    1: required i32 code
    2: required string msg
    3: required EvalRun data
}

struct ListEvalRunsRequest {
    1: required i64 dataset_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional i32 limit // 默认 20
}

struct ListEvalRunsResponse {
    1: required i32 code
    2: required string msg
    3: required list<EvalRun> data
}

struct GetEvalRunRequest {
    1: required i64 run_id (agw.js_conv = "str", api.js_conv = "true")
}

struct GetEvalRunResponse {
    1: required i32 code
    2: required string msg
    3: required EvalRunDetail data
}

struct CancelEvalRunRequest {
    1: required i64 run_id (agw.js_conv = "str", api.js_conv = "true")
}

struct CancelEvalRunResponse {
    1: required i32 code
    2: required string msg
    3: required EvalRun data
}

service EvalRunService {
    CreateEvalRunResponse CreateEvalRun(1: CreateEvalRunRequest request) (api.post = "/api/eval/run/create")

    ListEvalRunsResponse ListEvalRuns(1: ListEvalRunsRequest request) (api.get = "/api/eval/run/list")

    GetEvalRunResponse GetEvalRun(1: GetEvalRunRequest request) (api.get = "/api/eval/run/detail")

    CancelEvalRunResponse CancelEvalRun(1: CancelEvalRunRequest request) (api.post = "/api/eval/run/cancel")

    CompareEvalRunsResponse CompareEvalRuns(1: CompareEvalRunsRequest request) (api.get = "/api/eval/run/compare")

    // ---- 阶段 8 · M5：检索层评测（不调 LLM，直接跑召回，算 hit@k / MRR@k / recall@k / nDCG@k）----
    CreateEvalRunResponse CreateEvalRetrievalRun(1: CreateEvalRetrievalRunRequest request) (api.post = "/api/eval/retrieval/run/create")
}

// ============================================================
// M4：报告与对比 —— 两个 run（通常是同一 agent 的两个 version）的逐 case diff
//
//   * base = 较早的那次 run（created_at 小，通常是旧 version）；target = 较晚的那次
//   * 可比前提：同一 space + 同一 dataset_id，否则 100000001 拦下
//   * change 按「是否 passed」判定，分数差另列 score_delta：
//       1 双过 / 2 转好 / 3 转坏 / 4 双未过 / 5 仅基线有 / 6 仅对比方有
//     error(3) 计入「未过」参与转好转坏（新版本跑挂本身就是回归），但状态如实展示
//   * 指标含 cost / latency：可观测与可评测是同一根数据
//   * cases 按 case_id 升序返回，排序与筛选交给前端
// ============================================================

// 对比的一侧：run 概览 + 由 eval_result 聚合的指标
struct EvalRunCompareSide {
    1: required i64 run_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string version
    3: optional i16 status
    4: optional i32 case_total
    5: optional i32 case_passed
    6: optional double pass_rate
    7: optional double avg_score
    8: optional i64 total_cost            // 微美元，各 case cost 之和
    9: optional i64 total_latency_ms     // 各 case 耗时之和
    // ---- 阶段 8 · M5：mode=2 时带检索指标（0~1）----
    10: optional i32 metric_k            // 本 run 冻结的指标截断 k
    11: optional double hit_at_k
    12: optional double mrr_at_k
    13: optional double recall_at_k
    14: optional double ndcg_at_k
}

// 差值一律 target - base：pass_rate / avg_score 正数更优，cost / latency 正数更贵更慢
struct EvalRunCompareDelta {
    1: optional double pass_rate_delta
    2: optional double avg_score_delta
    3: optional i64 cost_delta
    4: optional i64 latency_delta_ms
}

struct EvalRunCompareCounts {
    1: required i32 improved
    2: required i32 regressed
    3: required i32 both_passed
    4: required i32 both_failed
    5: required i32 base_only
    6: required i32 target_only
}

// 单个用例的对比：base / target 各自一条 EvalResult（单边缺失时缺省那个为 null）
struct EvalRunCompareCase {
    1: required i64 case_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional string case_input
    3: required i16 change               // 见上方六分类
    4: optional i16 score_delta          // target.score - base.score；单边缺失时缺省
    5: optional EvalResult base
    6: optional EvalResult target
}

struct EvalRunCompare {
    1: required EvalRunCompareSide base
    2: required EvalRunCompareSide target
    3: required EvalRunCompareDelta delta
    4: required EvalRunCompareCounts counts
    5: required list<EvalRunCompareCase> cases
}

struct CompareEvalRunsRequest {
    1: required i64 base_run_id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 target_run_id (agw.js_conv = "str", api.js_conv = "true")
}

struct CompareEvalRunsResponse {
    1: required i32 code
    2: required string msg
    3: required EvalRunCompare data
}

// ---------------- 选版本（评测目标必须是一个已发布的不可变版本） ----------------

struct EvalVersionInfo {
    1: required i64 version_id (agw.js_conv = "str", api.js_conv = "true")
    2: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
    3: required string version // 如 v3
    4: optional string name    // 版本名（发布时填的名字）
    5: optional string version_desc
    6: optional bool online    // 是否为当前线上版本
    7: required i64 created_at
}

struct ListEvalVersionsRequest {
    1: required i64 agent_id (agw.js_conv = "str", api.js_conv = "true")
}

struct ListEvalVersionsResponse {
    1: required i32 code
    2: required string msg
    3: required list<EvalVersionInfo> data
}

service EvalVersionService {
    ListEvalVersionsResponse ListEvalVersions(1: ListEvalVersionsRequest request) (api.get = "/api/eval/version/list")
}

// ============================================================
// 阶段 8 · M5：RAG 专项 —— 检索层评测
//
//   业界把 RAG 评测分两层，M5 只做第一层，与 M2~M4 的端到端对话评测并列而非替代：
//     * 检索层（本块）：问一句，该召回的片段排第几 → hit@k / MRR@k / recall@k / nDCG@k
//     * 生成层（M5.2 可选）：context precision / recall / faithfulness（LLM judge）
//
//   标注规范（业界通行做法）：
//     * chunk 级分级相关（0 无关 / 1 相关 / 2 高度相关），不是文档级
//     * 也可开文档级宽松模式：命中该文档任一切片即算相关（doc_level = true），标注成本低一个数量级
//     * 「未标注」的用例不进任何检索指标的分母 —— 不当作 0 分
//     * k 必须显式固定并写进指标名（hit@5 / MRR@5），随 run 冻结进 RunConfig
// ============================================================

// chunk 级标注；doc_level 模式下只有 document_id 参与判定
struct EvalChunkLabel {
    1: required i64 slice_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional i64 document_id (agw.js_conv = "str", api.js_conv = "true")
    3: optional i16 grade      // 0 无关 / 1 相关 / 2 高度相关；缺省 = 1
}

// 检索参数：随 run 冻结，改配置不改历史报告
struct EvalRetrievalConfig {
    1: optional i32 top_k           // 检索深度，默认 10
    2: optional i32 k               // 指标截断 k，默认 5
    3: optional list<string> routes // rrf / bm25 / dense / rerank；缺省 = rerank（与对话链路一致）
    4: optional double min_rerank   // rerank 门槛，阶段 6 对话链路默认 0.3
    5: optional bool doc_level      // true = 命中该文档任一切片即算相关
}

// 单条命中（下钻用）：名次由数组顺序表达；grade 是该切片在用例标注里的相关度
struct EvalRetrievalHit {
    1: required i64 slice_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional i64 document_id (agw.js_conv = "str", api.js_conv = "true")
    3: optional double score
    4: optional i16 grade      // -1 / 缺省 = 未标注
}

struct CreateEvalRetrievalRunRequest {
    1: required i64 dataset_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional EvalRetrievalConfig retrieval // 缺省取数据集上的配置
}
