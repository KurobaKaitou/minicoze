import { useState } from 'react';
import { Button } from 'antd';
import { CloseOutlined } from '@ant-design/icons';
import { KIND_META } from './types';
import {
  formatClock,
  formatDuration,
  formatThroughput,
  formatTokens,
} from './format';
import type { TrajectoryRecord, TrajectoryTurn } from './types';
import { WorkflowExecutionDrawer } from './WorkflowExecutionDrawer';

/**
 * 事件检查器：选中台账某行后展示该记录的完整信息。
 * 对齐 harness 的 TrajectoryDetails：
 *   状态 / 用途 / 提供方 / 模型 / 用量 / 计时，加内容分页（概述 / 参数 / 结果…）。
 */

interface Props {
  turn: TrajectoryTurn;
  record: TrajectoryRecord;
  onClose: () => void;
}

export function TrajectoryInspector({ turn, record, onClose }: Props) {
  const [tabKey, setTabKey] = useState(record.tabs[0]?.key ?? 'content');
  /** 正在下钻的 workflow 执行 id；null = 抽屉关闭 */
  const [wfExecutionId, setWfExecutionId] = useState<string | null>(null);
  const meta = KIND_META[record.kind];
  const duration =
    record.endedAt == null ? null : record.endedAt - record.startedAt;
  const usage = turn.request.usage;
  const activeTab = record.tabs.find((t) => t.key === tabKey) ?? record.tabs[0];

  return (
    <aside className="traj-inspector">
      <div className="traj-inspector-head">
        <span className={`traj-kind-tag traj-tone-${meta.tone}`}>
          {meta.label}
        </span>
        <span className="traj-inspector-title">事件详情</span>
        <Button
          type="text"
          size="small"
          className="traj-inspector-close"
          icon={<CloseOutlined />}
          onClick={onClose}
          aria-label="关闭详情"
        />
      </div>

      <div className="traj-inspector-body">
        {/* 摘要信息 */}
        <dl className="traj-meta-list">
          <div className="traj-meta-row">
            <dt>状态</dt>
            <dd>
              {record.status === 'running'
                ? '进行中'
                : record.status === 'error'
                  ? '失败'
                  : '已完成'}
            </dd>
          </div>
          <div className="traj-meta-row">
            <dt>轮次</dt>
            <dd>
              第 {turn.turn} 轮{turn.runId ? ` · run ${turn.runId}` : ''}
            </dd>
          </div>
          {turn.model && (
            <div className="traj-meta-row">
              <dt>模型</dt>
              <dd>
                {turn.model.name || '未知'}
                {turn.model.provider ? ` · ${turn.model.provider}` : ''}
              </dd>
            </div>
          )}
          <div className="traj-meta-row">
            <dt>上下文上限</dt>
            <dd>
              {/* 0 = 未知（模型已删除或未配置），不显示成「0 tokens」 */}
              {turn.model && turn.model.contextWindow > 0
                ? `${formatTokens(turn.model.contextWindow)} tokens`
                : '未知'}
            </dd>
          </div>
          <div className="traj-meta-row">
            <dt>开始时间</dt>
            <dd>{formatClock(record.startedAt)}</dd>
          </div>
          <div className="traj-meta-row">
            <dt>时长</dt>
            <dd>{duration == null ? '进行中' : formatDuration(duration)}</dd>
          </div>
          <div className="traj-meta-row">
            <dt>首 token 延迟</dt>
            <dd>
              {turn.request.ttftMs === undefined
                ? '未记录'
                : formatDuration(turn.request.ttftMs)}
            </dd>
          </div>
          <div className="traj-meta-row">
            <dt>平均吞吐</dt>
            <dd>
              {/*
                口径：输出 tokens ÷ 整轮请求耗时（created_at → completed_at）。
                不用「首 token → 落库」当分母：first_token_at 是后端单次写入的时间戳，
                历史脏数据会让分母塌成几十毫秒，算出几万 tok/s 这种假数字。
                整轮窗口只用可靠的两个端点，且含等待时间，所以标注为「平均」。
              */}
              {record.kind === 'assistant'
                ? formatThroughput(
                    usage?.outputTokens,
                    turn.request.endedAt == null
                      ? null
                      : turn.request.endedAt - turn.request.startedAt,
                  )
                : '—'}
            </dd>
          </div>
        </dl>

        {/* workflow 工具：下钻看这次工具调用内部跑的画布节点 */}
        {record.executionId && (
          <div className="traj-section">
            <div className="traj-section-title">关联执行</div>
            <button
              type="button"
              className="traj-wf-open"
              onClick={() => setWfExecutionId(record.executionId ?? null)}
            >
              查看工作流执行 #{record.executionId}
            </button>
          </div>
        )}

        {/* 本轮携带的上下文（来自 run 落库时的请求快照） */}
        {turn.context && (
          <div className="traj-section">
            <div className="traj-section-title">本轮上下文</div>
            <dl className="traj-meta-list">
              <div className="traj-meta-row">
                <dt>携带历史</dt>
                <dd>{turn.context.messageCount} 条</dd>
              </div>
              <div className="traj-meta-row">
                <dt>轮数上限</dt>
                <dd>
                  {turn.context.rounds > 0
                    ? `最近 ${turn.context.rounds} 轮`
                    : '未记录'}
                </dd>
              </div>
              <div className="traj-meta-row">
                <dt>历史 tokens</dt>
                {/* 快照只存了消息 id/role/时间，没有正文 → 无法计价，不猜 */}
                <dd>
                  {turn.context.tokens === undefined
                    ? '未记录'
                    : formatTokens(turn.context.tokens)}
                </dd>
              </div>
            </dl>
          </div>
        )}

        {/* token 用量 */}
        <div className="traj-section">
          <div className="traj-section-title">Token 用量</div>
          {usage === undefined ? (
            <div className="traj-section-empty">
              本次请求未报告用量（后端接入 usage 后显示）
            </div>
          ) : (
            <dl className="traj-meta-list">
              <div className="traj-meta-row">
                <dt>输入</dt>
                <dd>{formatTokens(usage.inputTokens)}</dd>
              </div>
              <div className="traj-meta-row">
                <dt>输出</dt>
                <dd>{formatTokens(usage.outputTokens)}</dd>
              </div>
              <div className="traj-meta-row">
                <dt>推理</dt>
                <dd>{formatTokens(usage.reasoningTokens)}</dd>
              </div>
              <div className="traj-meta-row">
                <dt>缓存读取</dt>
                <dd>{formatTokens(usage.cachedTokens)}</dd>
              </div>
            </dl>
          )}
        </div>

        {/* 内容分页 */}
        {record.tabs.length > 0 && (
          <div className="traj-section traj-section-grow">
            <div className="traj-tabs">
              {record.tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={`traj-tab${t.key === activeTab.key ? ' active' : ''}`}
                  onClick={() => setTabKey(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <pre className="traj-code">{activeTab.content || '（无内容）'}</pre>
          </div>
        )}
      </div>

      <WorkflowExecutionDrawer
        key={record.executionId ?? 'none'}
        executionId={wfExecutionId}
        onClose={() => setWfExecutionId(null)}
      />
    </aside>
  );
}

export default TrajectoryInspector;
