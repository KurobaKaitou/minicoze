/**
 * 上游变量收集（VariableTextarea 的 `{{` 补全用）。
 *
 * 实现已收敛到 `@/service/workflow`：每种节点的输出名表只有一份，
 * 变量补全与保存前校验（`validateGraph` 的变量引用检查）共用，避免两处各写一套漂移。
 */
export type { UpstreamVar } from '@/service/workflow';
export { collectUpstreamVars } from '@/service/workflow';
