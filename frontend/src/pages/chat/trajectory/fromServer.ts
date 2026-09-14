import type { TrajectoryRun } from '@/service/types';
import { formatDuration, toSummary } from './format';
import type {
  TrajectoryRecord,
  TrajectoryStatus,
  TrajectoryTab,
  TrajectoryTurn,
} from './types';

/**
 * 服务端轨迹（GET /api/conversation/trajectory）→ 轨迹视图数据模型。
 *
 * 后端只给出一次 run 的四个时刻（created_at / first_token_at / completed_at /
 * failed_at）与本轮消息行。严格遵循「不虚构」：接口没给的量（思考与正文各自的
 * 耗时、工具调用、上下文构成、推理与缓存 token）一律不编造，UI 显示占位符。
 *
 * 因此每轮能还原出的记录是：
 *   上下文  请求下发 → 首个 token（首 token 延迟，真实可测）
 *   用户    该轮的 user 消息（瞬时事件）
 *   助手    首个 token → 助手消息落库（生成过程），思考过程作为分页而非独立记录
 *           —— 后端没有分开记录思考与正文的结束时刻，拆成两条会画成两个完全
 *              重叠的色块，那是视觉上的虚构。
 *   错误    失败原因（failed 时）
 */

/** 后端 run status → 轨迹状态 */
function statusOf(run: TrajectoryRun): TrajectoryStatus {
  if (run.status === 'failed') return 'error';
  if (run.status === 'completed') return 'complete';
  return 'running';
}

/** 结束时刻：completed_at / failed_at 为 0 表示该事件尚未发生 */
function endedAtOf(run: TrajectoryRun): number | null {
  if (run.completed_at > 0) return run.completed_at;
  if (run.failed_at > 0) return run.failed_at;
  return null;
}

function jsonTab(key: string, label: string, value: unknown): TrajectoryTab {
  return { key, label, language: 'json', content: JSON.stringify(value, null, 2) };
}

function contentTab(
  key: string,
  label: string,
  content: string,
): TrajectoryTab {
  return { key, label, content: content || '（空内容）' };
}

function runToTurn(run: TrajectoryRun, index: number): TrajectoryTurn {
  const turn = index + 1;
  const status = statusOf(run);
  const endedAt = endedAtOf(run);
  const ttftMs =
    run.first_token_at > 0 && run.created_at > 0
      ? Math.max(0, run.first_token_at - run.created_at)
      : undefined;
  const records: TrajectoryRecord[] = [];

  // ① 请求下发 → 首个 token：本轮唯一能精确测量的等待。
  //    四种情形分开处理，避免把「没测到」画成「测到很久」：
  //      收到首 token          → 真实跨度
  //      失败且未收到          → 跨度到失败时刻（确实等了这么久）
  //      进行中且未收到        → 只画起点（不虚构跨度）
  //      已完成但未上报首 token → 退化为瞬时事件，不冒充耗时
  let dispatchEnd: number | null;
  let dispatchSummary: string;
  let dispatchStatus: TrajectoryStatus;
  if (run.first_token_at > 0) {
    dispatchEnd = run.first_token_at;
    dispatchSummary = `等待首 token · ${formatDuration(ttftMs)}`;
    dispatchStatus = 'complete';
  } else if (status === 'error') {
    dispatchEnd = run.failed_at > 0 ? run.failed_at : null;
    dispatchSummary = '请求失败 · 未收到首 token';
    dispatchStatus = 'error';
  } else if (status === 'running') {
    dispatchEnd = null;
    dispatchSummary = '等待首 token…';
    dispatchStatus = 'running';
  } else {
    dispatchEnd = run.created_at;
    dispatchSummary = '首 token 未上报（提供方未返回计时）';
    dispatchStatus = 'complete';
  }

  records.push({
    id: `r${run.run_id}-dispatch`,
    kind: 'context',
    summary: dispatchSummary,
    startedAt: run.created_at,
    endedAt: dispatchEnd,
    status: dispatchStatus,
    tabs: [
      {
        key: 'summary',
        label: '概述',
        content: [
          `模型：${run.model_name}${run.provider_name ? ` · ${run.provider_name}` : ''}`,
          `状态：${run.status}`,
          ttftMs === undefined
            ? '首 token：未收到（失败或提供方未上报）'
            : `首 token 延迟：${formatDuration(ttftMs)}`,
          endedAt == null
            ? '本轮仍在进行中'
            : `总时长：${formatDuration(endedAt - run.created_at)}`,
          `本轮消息：${run.messages.length} 条`,
        ].join('\n'),
      },
      jsonTab('timing', '计时', {
        run_id: run.run_id,
        status: run.status,
        created_at: run.created_at,
        first_token_at: run.first_token_at,
        completed_at: run.completed_at,
        failed_at: run.failed_at,
      }),
    ],
  });

  // ② 本轮消息：user 为瞬时事件，assistant 覆盖「首个 token → 落库」的生成窗口
  for (const message of run.messages) {
    const id = `r${run.run_id}-m${message.message_id}`;
    if (message.role === 'user') {
      records.push({
        id,
        kind: 'user',
        summary: toSummary(message.content),
        startedAt: message.created_at,
        endedAt: message.created_at,
        status: 'complete',
        tabs: [
          contentTab('content', '内容', message.content),
          jsonTab('meta', '元信息', {
            message_id: message.message_id,
            role: message.role,
            created_at: message.created_at,
          }),
        ],
      });
      continue;
    }

    const startedAt =
      run.first_token_at > 0 ? run.first_token_at : run.created_at;
    // 正文与思考必须用不同的 tab key，否则检查器里 React key 会撞
    const tabs: TrajectoryTab[] = [
      contentTab('content', '正文', message.content),
    ];
    if (message.reasoning_content) {
      tabs.push(
        contentTab('reasoning', '思考过程', message.reasoning_content),
      );
    }
    tabs.push(
      jsonTab('meta', '元信息', {
        message_id: message.message_id,
        role: message.role,
        created_at: message.created_at,
        reasoning_length: message.reasoning_content?.length ?? 0,
      }),
    );
    records.push({
      id,
      kind: 'assistant',
      summary: toSummary(message.content) || '（空回复）',
      startedAt,
      endedAt: message.created_at,
      status: status === 'error' ? 'error' : 'complete',
      tabs,
    });
  }

  // ③ 失败原因
  if (status === 'error' || run.last_error) {
    const at = run.failed_at > 0 ? run.failed_at : (endedAt ?? run.created_at);
    records.push({
      id: `r${run.run_id}-error`,
      kind: 'error',
      summary: run.last_error ? toSummary(run.last_error) : '本轮请求失败',
      startedAt: at,
      endedAt: at,
      status: 'error',
      tabs: [
        {
          key: 'error',
          label: '错误',
          content: run.last_error || '后端未记录失败原因',
        },
      ],
    });
  }

  const hasUsage =
    run.input_tokens !== undefined || run.output_tokens !== undefined;

  return {
    turn,
    runId: run.run_id,
    request: {
      number: turn,
      startedAt: run.created_at,
      endedAt,
      status,
      ttftMs,
      usage: hasUsage
        ? { inputTokens: run.input_tokens, outputTokens: run.output_tokens }
        : undefined,
      error: run.last_error,
    },
    model: {
      name: run.model_name,
      provider: run.provider_name,
      // 该接口不返回上下文上限，保持未知而不是猜一个
      contextWindow: 0,
    },
    records,
  };
}

/** 服务端 run 列表（按 run 升序）→ 轨迹轮次 */
export function runsToTurns(runs: TrajectoryRun[]): TrajectoryTurn[] {
  return runs.map(runToTurn);
}
