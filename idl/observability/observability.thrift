namespace go observability

// ============================================================
// 成本聚合（阶段 7 · 可观测性基座）
//
//   * cost 单位一律**微美元**（1e-6 USD），来源是 run_record.cost（落库时算好）
//   * price 语义：每 1M token 的美元数 → cost_uusd = round(in × in_price + out × out_price)
//   * 聚合只读 run_record，不重算历史：改定价不影响已落库的 cost
//   * 必须按 space_id 过滤（空间隔离），越权直接查不到
// ============================================================

// 一个聚合桶：group_by=day → key=YYYY-MM-DD；=agent → key=agent_id；=model → key=model_id
struct CostBucket {
    1: required string key
    2: optional string label      // 展示名（agent 名 / 模型名）；day 桶为空
    3: required i64 runs          // run 数
    4: required i64 input_tokens
    5: required i64 output_tokens
    6: required i64 cache_read_tokens
    7: required i64 cost          // 微美元；无定价的 run 计 0
}

struct CostSummaryRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional i64 from_ms       // 不传 = 不限下界
    3: optional i64 to_ms         // 不传 = 不限上界
    4: optional string group_by   // day | agent | model，默认 day
}

struct CostSummaryResponse {
    1: required i32 code
    2: required string msg
    3: required list<CostBucket> data
}

service ObservabilityService {
    CostSummaryResponse CostSummary(1: CostSummaryRequest request) (api.get = "/api/observability/cost/summary")
}
