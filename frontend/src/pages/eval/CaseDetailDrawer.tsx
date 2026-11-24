import { useState } from 'react';
import { Button, Drawer, Empty } from 'antd';
import { StatusTag } from '@/components/StatusTag';
import { TrajectorySpans } from '@/pages/bot/ide/trajectory/TrajectorySpans';
import { WorkflowExecutionDrawer } from '@/pages/bot/ide/trajectory/WorkflowExecutionDrawer';
import type {
  EvalDatasetMode,
  EvalResult,
  EvalRetrievalHit,
} from '@/service/eval';
import { formatMicroUSD } from '@/utils/format';
import { RESULT_STATUS, fmtDuration, isScoringPending } from './shared';
import { GRADE_META, rankToneOf } from './metrics';

interface Props {
  /** 数据集类型：对话评测看回答，检索评测看名次 */
  mode: EvalDatasetMode;
  /** null = 关闭；结果由父级从 run detail 里取，避免这里再发一次请求 */
  result: EvalResult | null;
  /** 来源标签（「基线 v3」/「对比 v5」），从对比矩阵进入时带 */
  sideLabel?: string;
  onClose: () => void;
}

/** 命中列表里的一行：名次 + 切片 id + 分数 + 标注相关度 */
function HitRow({ hit, rank }: { hit: EvalRetrievalHit; rank: number }) {
  const grade = GRADE_META[hit.grade ?? -1];
  return (
    <div className="rank-hit">
      <span
        className={`rank-chip ${rankToneOf(hit.grade !== undefined && hit.grade >= 1 ? rank : 0)}`}
      >
        {rank}
      </span>
      <span className="rank-hit-id" title={`slice ${hit.slice_id}`}>
        slice {hit.slice_id}
        {hit.document_id ? ` · doc ${hit.document_id}` : ''}
      </span>
      <div style={{ flex: 1 }} />
      {hit.score !== undefined && (
        <span className="rank-hit-score">score {hit.score.toFixed(3)}</span>
      )}
      {grade ? (
        <StatusTag tone={grade.tone}>{grade.label}</StatusTag>
      ) : (
        <span style={{ fontSize: 11, color: 'var(--mc-text-tertiary)' }}>
          未标注
        </span>
      )}
    </div>
  );
}

/**
 * 单用例详情抽屉 —— 全页唯一的抽屉。
 *
 * 之前的结构是「运行列表 → 报告抽屉 → 对比抽屉 → 展开行」，越钻越深且丢上下文；
 * 现在聚合视图在实验表里展开、对比在实验表下方内嵌，抽屉只负责「一条用例到底怎么样」：
 *   对话评测：输入 / 输出 / 判分理由 / 执行片段
 *   检索评测：输入 / 名次与 nDCG / 逐条命中（含标注相关度）
 */
export function CaseDetailDrawer({ mode, result, sideLabel, onClose }: Props) {
  const rank = result?.hit_rank;
  const rankTone = rankToneOf(rank);
  /** 工作流数据集的 case：点开看那次执行的节点时间线（复用对话轨迹的抽屉） */
  const [workflowExecutionId, setWorkflowExecutionId] = useState<string | null>(
    null,
  );

  return (
    <Drawer
      title={
        <span
          style={{
            display: 'inline-flex',
            gap: 8,
            alignItems: 'center',
          }}
        >
          用例详情
          {sideLabel && <StatusTag tone="neutral">{sideLabel}</StatusTag>}
        </span>
      }
      open={!!result}
      width={760}
      onClose={onClose}
      destroyOnHidden
    >
      {!result ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未选择用例" />
      ) : (
        <>
          <div className="detail-block">
            <div className="detail-label">输入</div>
            <div className="detail-text">
              {result.case_input || `用例 #${result.case_id}`}
            </div>
          </div>

          <div className="stat-row" style={{ marginBottom: 16 }}>
            {mode === 2 ? (
              <>
                <div className="stat-card">
                  <div className="stat-label">首个命中名次</div>
                  <div className="stat-value">
                    {rank === undefined
                      ? '未标注'
                      : rank > 0
                        ? `#${rank}`
                        : '未命中'}
                  </div>
                  <div className="stat-hint">
                    {rank === undefined
                      ? '该用例没有标注，不进指标分母'
                      : rank > 0
                        ? `倒数 ${(1 / rank).toFixed(2)}（MRR 贡献）`
                        : 'top-k 内没有相关切片'}
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">nDCG@k</div>
                  <div className="stat-value">
                    {result.ndcg !== undefined ? result.ndcg.toFixed(3) : '—'}
                  </div>
                  <div className="stat-hint">按标注分级折算的排序质量</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">命中 / 标注</div>
                  <div className="stat-value">
                    {result.recall_hits ?? 0} / {result.recall_total ?? 0}
                  </div>
                  <div className="stat-hint">相关切片召回比例</div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">检索耗时</div>
                  <div className="stat-value">
                    {fmtDuration(result.latency_ms)}
                  </div>
                  <div className="stat-hint">不调 LLM，无 token 成本</div>
                </div>
              </>
            ) : (
              <>
                <div className="stat-card">
                  <div className="stat-label">状态</div>
                  <div className="stat-value">
                    {isScoringPending(result) ? (
                      <StatusTag tone="neutral">待评分</StatusTag>
                    ) : (
                      <StatusTag
                        tone={RESULT_STATUS[result.status]?.tone ?? 'neutral'}
                      >
                        {RESULT_STATUS[result.status]?.label ?? result.status}
                      </StatusTag>
                    )}
                  </div>
                  <div className="stat-hint">
                    {isScoringPending(result)
                      ? '历史数据：M2 期未评分，不当作 0 分通过'
                      : `分数 ${result.score}`}
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">耗时</div>
                  <div className="stat-value">
                    {fmtDuration(result.latency_ms)}
                  </div>
                </div>
                <div className="stat-card">
                  <div className="stat-label">成本</div>
                  <div className="stat-value">
                    {result.cost ? formatMicroUSD(result.cost) : '未结算'}
                  </div>
                </div>
              </>
            )}
          </div>

          {mode === 2 ? (
            <div className="detail-block">
              <div className="detail-label">命中列表（按名次）</div>
              {(result.retrieved ?? []).length === 0 ? (
                <div className="detail-muted">这次没有召回到任何切片</div>
              ) : (
                (result.retrieved ?? []).map((hit, index) => (
                  <HitRow
                    key={`${hit.slice_id}-${index}`}
                    hit={hit}
                    rank={index + 1}
                  />
                ))
              )}
              {rankTone === 'rank-miss' && (
                <div className="detail-muted" style={{ marginTop: 8 }}>
                  标注里的相关切片一个都没进 top-k，检查语料覆盖或切片粒度
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="detail-block">
                <div className="detail-label">判分依据</div>
                <div className="detail-text">{result.reason || '—'}</div>
              </div>
              <div className="detail-block">
                <div className="detail-label">回答</div>
                {result.output ? (
                  <pre className="detail-pre">{result.output}</pre>
                ) : (
                  <div className="detail-muted">
                    无回答内容{result.reason ? `（${result.reason}）` : ''}
                  </div>
                )}
              </div>
              {result.chat_run_id && (
                <TrajectorySpans runId={result.chat_run_id} />
              )}
              {result.workflow_execution_id && (
                <div className="detail-block">
                  <div className="detail-label">执行轨迹</div>
                  <Button
                    size="small"
                    onClick={() =>
                      setWorkflowExecutionId(
                        result.workflow_execution_id ?? null,
                      )
                    }
                  >
                    查看工作流执行 #{result.workflow_execution_id}
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}
      <WorkflowExecutionDrawer
        key={workflowExecutionId ?? 'none'}
        executionId={workflowExecutionId}
        onClose={() => setWorkflowExecutionId(null)}
      />
    </Drawer>
  );
}
