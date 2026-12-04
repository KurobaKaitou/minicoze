-- 阶段 9 · M4：节点级 trace（workflow 执行挂到 trace_span 上）
--
-- 设计要点：
--   1. **不新建表**：trace_span 的 span_type 早有 node 预留，parent_span_id / duration_ms /
--      tokens / meta 都现成；M4 只是给它加一个 workflow 维度
--   2. run_id 与 execution_id **互斥**：chat 侧 run_id > 0 且 execution_id = 0；
--      workflow 侧 execution_id > 0 且 run_id = 0。查询必须带其中一个条件 ——
--      否则 ListRunSpans(runID) 会把 workflow 的 span 一起捞出来（两个 id 空间会撞）
--   3. 一个画布节点一条 node span：name = 节点 id，meta 存 {node_type, seq, cost_ms, error}
--      （将来若要 llm 子 span，用 parent_span_id 指向 node span，不用改表）
--   4. 幂等：可重复执行（ADD COLUMN IF NOT EXISTS / CREATE INDEX IF NOT EXISTS）

alter table trace_span add column if not exists execution_id bigint not null default 0;

comment on column trace_span.execution_id is 'Owner Workflow Execution ID (workflow_execution.id); mutually exclusive with run_id: exactly one of run_id / execution_id is non-zero';
comment on column trace_span.span_type is 'Span Type: llm / tool / retrieval / run / node (node = workflow canvas node, stage 9 M4)';

create index if not exists idx_trace_span_execution on trace_span (execution_id, start_at);
