-- ============================================================
-- 阶段 8 · M5：RAG 专项（检索层评测）—— 只加列，不改既有表定义
--
--   设计要点（与 idl/eval/eval.thrift 的 M5 注释块一一对应）：
--   * 评测分两层：M1~M4 是「对话评测（端到端）」；M5 是「检索层」hit@k / MRR@k / recall@k / nDCG@k
--   * 数据集分型：eval_dataset.mode 1 = 对话评测 / 2 = 检索评测（缺省 1，老数据语义不变）
--   * 标注是 chunk 级分级相关（0/1/2），存在 eval_case.labels；
--     「未标注」的用例不进任何检索指标的分母（不当作 0 分）
--   * 指标聚合走整数列（万分比），不用浮点累加：MRR / recall / nDCG 都是 Σ 万分比 → 应用层除总数
--   * k / routes / top_k / min_rerank 随 run 冻结进 eval_run.config（RunConfig 快照），改配置不改历史报告
--
--   执行方式（已初始化的库）：
--     docker exec -i minicoze-postgres psql -U minicoze -d minicoze < docker/init/12-eval-rag.sql
-- ============================================================

-- ------------------------------------------------------------
-- 1. 数据集：分型 + 检索目标与参数
-- ------------------------------------------------------------
ALTER TABLE eval_dataset
    ADD COLUMN IF NOT EXISTS mode          smallint NOT NULL DEFAULT 1,  -- 1 对话评测 / 2 检索评测
    ADD COLUMN IF NOT EXISTS knowledge_ids jsonb    NULL,                -- mode=2：["knowledge_id"] 数组
    ADD COLUMN IF NOT EXISTS retrieval     jsonb    NULL;                -- mode=2：{top_k,k,routes,min_rerank,doc_level}

COMMENT ON COLUMN eval_dataset.mode IS 'Dataset Mode: 1 = chat (end-to-end), 2 = retrieval (RAG layer)';
COMMENT ON COLUMN eval_dataset.knowledge_ids IS 'Knowledge Base IDs for retrieval mode (JSON array of ids)';
COMMENT ON COLUMN eval_dataset.retrieval IS 'Retrieval Params for retrieval mode: {top_k, k, routes, min_rerank, doc_level}';

CREATE INDEX IF NOT EXISTS idx_eval_dataset_mode ON eval_dataset (space_id, mode, deleted_at);

-- ------------------------------------------------------------
-- 2. 用例：chunk 级分级标注
--   [{"slice_id":"123","document_id":"45","grade":2}, ...]
--   grade：0 无关 / 1 相关 / 2 高度相关；空数组或 NULL = 未标注（不进检索指标分母）
-- ------------------------------------------------------------
ALTER TABLE eval_case
    ADD COLUMN IF NOT EXISTS labels jsonb NULL;

COMMENT ON COLUMN eval_case.labels IS 'Chunk-level graded relevance labels: [{slice_id, document_id, grade}]';

-- ------------------------------------------------------------
-- 3. 一次评测：分型 + 检索指标聚合
--   与既有 case_passed / score_sum 并列：
--     hit@k    = metric_hit / case_total
--     MRR@k    = mrr_sum / case_total / 10000
--     recall@k = recall_hits_sum / recall_total_sum
--     nDCG@k   = ndcg_sum / case_total / 10000
--   分母口径：case_total 只统计「有标注」的用例（未标注不参与）
-- ------------------------------------------------------------
ALTER TABLE eval_run
    ADD COLUMN IF NOT EXISTS mode             smallint NOT NULL DEFAULT 1,  -- 1 对话 / 2 检索
    ADD COLUMN IF NOT EXISTS metric_k         integer  NOT NULL DEFAULT 0,  -- 本 run 冻结的指标截断 k
    ADD COLUMN IF NOT EXISTS metric_hit       integer  NOT NULL DEFAULT 0,  -- 命中（top-k 内有相关）的用例数
    ADD COLUMN IF NOT EXISTS mrr_sum          bigint   NOT NULL DEFAULT 0,  -- Σ round(10000 / 首个命中名次)
    ADD COLUMN IF NOT EXISTS recall_hits_sum  bigint   NOT NULL DEFAULT 0,  -- Σ 命中的相关 chunk 数
    ADD COLUMN IF NOT EXISTS recall_total_sum bigint   NOT NULL DEFAULT 0,  -- Σ 标注的相关 chunk 数
    ADD COLUMN IF NOT EXISTS ndcg_sum         bigint   NOT NULL DEFAULT 0;  -- Σ round(10000 × nDCG@k)

COMMENT ON COLUMN eval_run.mode IS 'Run Mode: 1 = chat, 2 = retrieval';
COMMENT ON COLUMN eval_run.metric_k IS 'Frozen Cutoff k of Retrieval Metrics (hit@k / MRR@k / nDCG@k)';
COMMENT ON COLUMN eval_run.metric_hit IS 'Number of Cases Hit Within top-k';
COMMENT ON COLUMN eval_run.mrr_sum IS 'Sum of round(10000 / first relevant rank); MRR@k = mrr_sum / case_total / 10000';
COMMENT ON COLUMN eval_run.recall_hits_sum IS 'Sum of Relevant Chunks Retrieved Within top-k';
COMMENT ON COLUMN eval_run.recall_total_sum IS 'Sum of Labeled Relevant Chunks; recall@k = hits_sum / total_sum';
COMMENT ON COLUMN eval_run.ndcg_sum IS 'Sum of round(10000 * nDCG@k); nDCG@k = ndcg_sum / case_total / 10000';

-- ------------------------------------------------------------
-- 4. 单 case 结果：命中名次 + 逐条命中（下钻）
--   hit_rank NULL = 未评测 / 未标注；0 = 未命中；>0 = 首个相关 chunk 的名次
--   ndcg 以 0.0001 为单位（0..10000），NULL = 不适用
--   retrieved：top-k 命中快照 [{slice_id, document_id, score, grade}]，跑完即存，切片后续被改也不影响历史
-- ------------------------------------------------------------
ALTER TABLE eval_result
    ADD COLUMN IF NOT EXISTS hit_rank  smallint NULL,
    ADD COLUMN IF NOT EXISTS ndcg      integer  NULL,
    ADD COLUMN IF NOT EXISTS retrieved jsonb    NULL;

COMMENT ON COLUMN eval_result.hit_rank IS 'Rank of First Relevant Chunk in top-k; NULL = not evaluated, 0 = miss';
COMMENT ON COLUMN eval_result.ndcg IS 'Per-case nDCG@k in 1e-4 units (0..10000); NULL = not applicable';
COMMENT ON COLUMN eval_result.retrieved IS 'Top-k Retrieval Snapshot: [{slice_id, document_id, score, grade}]';

-- ------------------------------------------------------------
-- 5. 修订（2026-11-10，M5 落地时补的坑）
--   a) 补 per-case recall 的分子/分母列（idl 里的 EvalResult.recall_hits / recall_total 要落库）
--   b) hit_rank / ndcg 改「非空 + 哨兵值」：
--      生成出来的 PO 是 non-pointer int16 / int32，DB 里 NULL 扫描会直接报错，
--      而 chat 评测的 result 这两列天然是 NULL → 会把阶段 8 M1~M4 的报告一起带崩。
--      改用 -1 = 「未评测 / 未标注」，0 = 未命中 / nDCG 0，>0 = 正常值；TO 层把 -1 映射成「缺省」。
-- ------------------------------------------------------------
ALTER TABLE eval_result ADD COLUMN IF NOT EXISTS recall_hits  integer NOT NULL DEFAULT 0;
ALTER TABLE eval_result ADD COLUMN IF NOT EXISTS recall_total integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN eval_result.recall_hits IS 'Relevant Chunks Hit Within top-k (per case)';
COMMENT ON COLUMN eval_result.recall_total IS 'Labeled Relevant Chunks of This Case; 0 = unlabeled / not applicable';

UPDATE eval_result SET hit_rank = -1 WHERE hit_rank IS NULL;
UPDATE eval_result SET ndcg = -1 WHERE ndcg IS NULL;

ALTER TABLE eval_result ALTER COLUMN hit_rank SET DEFAULT -1;
ALTER TABLE eval_result ALTER COLUMN ndcg SET DEFAULT -1;
ALTER TABLE eval_result ALTER COLUMN hit_rank SET NOT NULL;
ALTER TABLE eval_result ALTER COLUMN ndcg SET NOT NULL;

COMMENT ON COLUMN eval_result.hit_rank IS 'Rank of First Relevant Chunk in top-k; -1 = not evaluated / unlabeled, 0 = miss';
COMMENT ON COLUMN eval_result.ndcg IS 'Per-case nDCG@k in 1e-4 units (0..10000); -1 = not applicable';
