-- ============================================================
-- 阶段 9 · M5 收尾：workflow_reference 支持「智能体 → 工作流」引用
--
-- 原语义：workflow_id = 引用者（工作流），refer_workflow_id = 被引用工作流，
--         refer_type = 1（子工作流）。
-- 新增：  refer_agent_id = 引用者（智能体），此时 workflow_id 恒为 0，
--         refer_type = 2（智能体工具）。
--
-- 为什么塞进这张表：工作流删除判重（MetaDAO.CascadeDelete 的 CountInbound）
-- 只读本表，因此 workflow 域不需要依赖 agent 域；agent 域本来就要依赖 workflow
-- （发布前校验），方向保持单向。
-- ============================================================

ALTER TABLE workflow_reference
    ADD COLUMN IF NOT EXISTS refer_agent_id bigint NOT NULL DEFAULT 0;

COMMENT ON COLUMN workflow_reference.refer_agent_id IS
    'Agent ID when refer_type = 2 (agent tool reference); 0 for workflow references';

-- 唯一索引要带上引用者维度，否则两个智能体引用同一个工作流会撞 uk
DROP INDEX IF EXISTS uk_workflow_reference;
CREATE UNIQUE INDEX IF NOT EXISTS uk_workflow_reference
    ON workflow_reference (workflow_id, refer_agent_id, refer_workflow_id, refer_type);

-- 按 agent 过滤（保存 / 删除智能体时按它清理）
CREATE INDEX IF NOT EXISTS idx_workflow_reference_agent
    ON workflow_reference (refer_agent_id) WHERE refer_agent_id > 0;

COMMENT ON COLUMN workflow_reference.refer_type IS '1 = sub workflow, 2 = agent tool';

-- 回填历史数据：single_agent_draft.workflow 兼容 {"workflow_ids":[...]} 与 [...]、["15"]
INSERT INTO workflow_reference (workflow_id, refer_agent_id, refer_workflow_id, refer_type, created_at)
SELECT 0,
       d.agent_id,
       t.workflow_id,
       2,
       (extract(epoch FROM clock_timestamp()) * 1000)::bigint
FROM single_agent_draft d
         CROSS JOIN LATERAL (
    SELECT CASE
               WHEN (e)::text ~ '^[0-9]+$' THEN ((e)::text)::bigint
               ELSE 0
END AS workflow_id
    FROM jsonb_array_elements_text(
        CASE jsonb_typeof(d.workflow)
            WHEN 'object' THEN coalesce(d.workflow -> 'workflow_ids', '[]'::jsonb)
            WHEN 'array'  THEN d.workflow
            ELSE '[]'::jsonb
        END
    ) AS e
) t
WHERE d.deleted_at IS NULL
  AND t.workflow_id > 0
ON CONFLICT DO NOTHING;