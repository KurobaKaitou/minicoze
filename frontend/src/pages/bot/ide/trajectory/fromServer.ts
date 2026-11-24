import type { TrajectoryRun } from '@/service/types';
import { parseCallIds, parseToolCallExt, parseToolCalls } from '@/service/chat';
import { formatDuration, formatTokens, formatUSD, toSummary } from './format';
import type {
  TrajectoryContext,
  TrajectoryRecord,
  TrajectoryStatus,
  TrajectoryTab,
  TrajectoryTurn,
} from './types';

/**
 * 服务端轨迹（GET /api/conversation/trajectory）→ 轨迹视图数据模型。
 *
 * 后端给出一次 run 的四个时刻（created_at / first_token_at / completed_at /
 * failed_at）、本轮消息行，以及落库时的请求快照（携带的历史条数、模型名、
 * 上下文上限）。严格遵循「不虚构」：接口没给的量（思考与正文各自的耗时、
 * 历史消息的 token 数、推理与缓存 token）一律不编造，UI 显示占位符。
 *
 * 因此每轮能还原出的记录是：
 *   上下文  请求下发 → 首个 token（首 token 延迟，真实可测）
 *           + 本轮携带的历史条数 / 轮数上限（来自请求快照）
 *   用户    该轮的 user 消息（瞬时事件）
 *   助手    首个 token → 助手消息落库（生成过程），思考过程作为分页而非独立记录
 *           —— 后端没有分开记录思考与正文的结束时刻，拆成两条会画成两个完全
 *              重叠的色块，那是视觉上的虚构。
 *   工具    一次调用 = 一条记录，跨度 = function_call 落库时刻 → tool_response
 *           落库时刻。两个时刻都由后端记录，是真实跨度不是估算。
 *   错误    失败原因（failed 时）
 */

/**
 * 本轮展示用的模型名。
 *
 * 优先用后端 join 出来的 model_name；模型已从库中删除时它会是空串，
 * 此时退回落库快照里的名字——否则历史轨迹的模型列会永久变成空白。
 */
function modelNameOf(run: TrajectoryRun): string {
  return run.model_name || run.model_name_snapshot || '';
}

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
  return {
    key,
    label,
    language: 'json',
    content: JSON.stringify(value, null, 2),
  };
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

  // 本轮携带的历史：history_count 是后端落库时的真实值，0 也有效（首轮对话）；
  // 快照缺失时后端不下发，此时是「未知」而非 0。
  const historyCount = run.history_count;
  const hasHistory = historyCount !== undefined;
  const modelLabel = modelNameOf(run);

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
          `模型：${modelLabel}${run.provider_name ? ` · ${run.provider_name}` : ''}`,
          `状态：${run.status}`,
          ttftMs === undefined
            ? '首 token：未收到（失败或提供方未上报）'
            : `首 token 延迟：${formatDuration(ttftMs)}`,
          endedAt == null
            ? '本轮仍在进行中'
            : `总时长：${formatDuration(endedAt - run.created_at)}`,
          `本轮消息：${run.messages.length} 条`,
          hasHistory
            ? `携带历史：${historyCount} 条` +
              (run.history_rounds ? `（轮数上限 ${run.history_rounds}）` : '')
            : '携带历史：未记录',
          run.context_window
            ? `上下文上限：${formatTokens(run.context_window)} tokens`
            : '上下文上限：未知（模型已删除或未配置）',
          run.cost !== undefined
            ? `成本：${formatUSD(run.cost)}${
                run.pricing
                  ? `（入价 $${run.pricing.input ?? 0} / 出价 $${run.pricing.output ?? 0} 每 1M tokens）`
                  : ''
              }`
            : '成本：未记录（早于阶段 7 的历史数据）',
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
      jsonTab('request', '请求快照', {
        model: run.model_name_snapshot ?? run.model_name,
        provider: run.provider_name,
        context_window: run.context_window,
        max_output_tokens: run.max_output_tokens,
        history_count: run.history_count,
        history_rounds: run.history_rounds,
        cost_usd_micro: run.cost,
        pricing: run.pricing,
      }),
    ],
  });

  // ②a 先把 function_call 消息按 call_id 索引出「调用起点」与「参数」。
  //     一条 function_call 可能带多个调用（模型一轮里同时调好几个工具），
  //     所以按 call_id 逐个记，不能一条消息画一个块。
  const callStartedAt = new Map<string, number>();
  const callArgs = new Map<string, string>();
  for (const message of run.messages) {
    if (message.message_type !== 'function_call') continue;
    for (const call of parseToolCalls(message.content)) {
      if (!call.id) continue;
      callStartedAt.set(call.id, message.created_at);
      if (call.function?.arguments != null) {
        callArgs.set(call.id, call.function.arguments);
      }
    }
    // Content 解析不出来（老数据 / 坏 JSON）时退回 ext.call_ids：
    // 至少起点还在，参数栏显示「未记录」，而不是编一个出来
    for (const callId of parseCallIds(message.ext)) {
      if (!callStartedAt.has(callId)) {
        callStartedAt.set(callId, message.created_at);
      }
    }
  }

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

    // 工具消息不能落进「助手正文」分支：function_call 的 Content 是 tool_calls
    // 的 JSON 数组、tool_response 的 Content 是工具返回原文，当正文渲染会变成两坨乱码。
    // 知识库召回卡片同理：Content 是召回 JSON，落进正文就是一坨 {"query":...}
    if (message.message_type === 'knowledge') {
      continue;
    }
    if (message.message_type === 'function_call') {
      // 已在 ②a 按 call_id 索引过；一次调用只该有一条记录，这里不重复出
      continue;
    }
    if (message.message_type === 'tool_response') {
      const ext = parseToolCallExt(message.ext);
      const callId = ext.call_id ?? '';
      const argsText = callId ? callArgs.get(callId) : undefined;
      const toolStartedAt = callStartedAt.get(callId) ?? run.created_at;
      const failed = ext.plugin_status === 'fail';
      // 摘要顺序是刻意的：工具名 → 状态 → 插件名。
      // 台账那一列只有 ~250px，而插件名常是「AI 生成 · 一长串描述」——
      // 把状态排在它后面会被 CSS 截断吃掉，可「成了没有」才是要一眼看见的。
      // 不带耗时：台账有专门的时间列（就是 started/ended 的差），重复放只会再挤掉状态。
      const label = ext.tool_name || callId || '工具';
      const state = failed ? '失败' : '完成';
      const summary = ext.plugin
        ? `${label} · ${state} · ${ext.plugin}`
        : `${label} · ${state}`;

      // workflow 工具：ext 里带工作流执行 id，检查器据此下钻看内部画布节点
      const executionId = ext.execution_id
        ? String(ext.execution_id)
        : undefined;
      records.push({
        id,
        kind: 'tool',
        summary,
        startedAt: toolStartedAt,
        endedAt: message.created_at,
        status: failed ? 'error' : 'complete',
        executionId,
        tabs: [
          {
            key: 'arguments',
            label: '参数',
            language: 'json',
            content: argsText ?? '（后端未记录参数）',
          },
          contentTab('result', '返回', message.content),
          jsonTab('meta', '元信息', {
            call_id: callId || undefined,
            tool_name: ext.tool_name,
            plugin: ext.plugin,
            http_status: ext.status,
            cost_ms: ext.cost_ms,
            plugin_status: ext.plugin_status,
            started_at: toolStartedAt,
            execution_id: ext.execution_id,
            ended_at: message.created_at,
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
      tabs.push(contentTab('reasoning', '思考过程', message.reasoning_content));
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

  // 快照缺失（老数据）→ 整个 context 留空，而不是编一个「0 条历史」
  const context: TrajectoryContext | undefined = hasHistory
    ? {
        messageCount: historyCount,
        rounds: run.history_rounds ?? 0,
        // tokens 无法从快照还原（只存了消息 id/role/时间，没有正文），留空
      }
    : undefined;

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
        ? {
            inputTokens: run.input_tokens,
            outputTokens: run.output_tokens,
            cachedTokens: run.cache_read_tokens,
          }
        : undefined,
      error: run.last_error,
    },
    model: {
      name: modelNameOf(run),
      provider: run.provider_name,
      // 模型已删除时后端不下发上限：保持 0（未知），不要猜
      contextWindow: run.context_window ?? 0,
      maxOutputTokens: run.max_output_tokens ?? 0,
      snapshotName: run.model_name_snapshot,
    },
    context,
    cost: run.cost,
    pricing: run.pricing,
    records,
  };
}

/** 服务端 run 列表（按 run 升序）→ 轨迹轮次 */
export function runsToTurns(runs: TrajectoryRun[]): TrajectoryTurn[] {
  return runs.map(runToTurn);
}
