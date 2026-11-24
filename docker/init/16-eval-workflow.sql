-- ============================================================
-- 阶段 9 收尾 · 评测绑定 workflow（M5 验收最后一条）
--   eval_dataset 加「目标是工作流」：target_type 1=agent / 2=workflow
--   eval_run     落快照：workflow 模式下 version_id 存 workflow commit_id
--   eval_result  留下钻入口：workflow_execution_id → 节点时间线
-- 约定同前：bigint 毫秒、软删 deleted_at、索引带表前缀
-- ============================================================

ALTER TABLE eval_dataset ADD COLUMN IF NOT EXISTS target_type smallint NOT NULL DEFAULT 1;
ALTER TABLE eval_dataset ADD COLUMN IF NOT EXISTS workflow_id bigint   NOT NULL DEFAULT 0;
COMMENT ON COLUMN eval_dataset.target_type IS 'Target Type: 1 = agent (default, backward compatible), 2 = workflow';
COMMENT ON COLUMN eval_dataset.workflow_id IS 'Workflow ID when target_type = 2; 0 for agent datasets';

ALTER TABLE eval_run ADD COLUMN IF NOT EXISTS target_type smallint NOT NULL DEFAULT 1;
ALTER TABLE eval_run ADD COLUMN IF NOT EXISTS workflow_id bigint   NOT NULL DEFAULT 0;
COMMENT ON COLUMN eval_run.target_type IS 'Target Type snapshot: 1 = agent, 2 = workflow';
COMMENT ON COLUMN eval_run.workflow_id IS 'Workflow ID when target_type = 2; 0 for agent runs';
COMMENT ON COLUMN eval_run.version_id  IS 'Pinned snapshot: single_agent_version.id when target_type = 1, workflow commit_id when target_type = 2';

ALTER TABLE eval_result ADD COLUMN IF NOT EXISTS workflow_execution_id bigint NOT NULL DEFAULT 0;
COMMENT ON COLUMN eval_result.workflow_execution_id IS 'workflow_execution.id when the dataset targets a workflow; 0 = not executed';

-- 注意：这里给 default 是对的（要为存量行回填 1/0），与「语义零值不给 default」不冲突
CREATE INDEX IF NOT EXISTS idx_eval_dataset_workflow ON eval_dataset (space_id, workflow_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_eval_run_workflow ON eval_run (workflow_id, created_at);