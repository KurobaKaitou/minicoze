import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { conversationApi } from '@/service/conversation';
import { formatTokens, toSummary } from './format';
import { runsToTurns } from './fromServer';
import type {
  TrajectoryContext,
  TrajectoryKind,
  TrajectoryModel,
  TrajectoryRecord,
  TrajectoryStatus,
  TrajectoryTab,
  TrajectoryTurn,
  TrajectoryUsage,
  TrajectoryUsageInput,
} from './types';

/**
 * 轨迹口径：只取当前 section。
 *
 * 「清空上下文」在后端是滚出一个新 section（O(1)），旧消息与旧 run 归档保留。
 * 轨迹页与对话页必须同口径 —— 否则对话页已经清空，轨迹页却还从「第 3 轮」开始
 * 计数，两个页面对不上。归档数据没有被删除，需要回看时把这里改成 false 即可。
 */
const CURRENT_SECTION_ONLY = true;

/**
 * 调用轨迹的数据源。
 *
 * 两个来源合成一份台账：
 *   1. 历史轮次 —— GET /api/conversation/trajectory（后端 run_record 台账，
 *      权威且跨刷新保留；字段口径见 fromServer.ts）。
 *   2. 进行中一轮 —— SSE 流式过程中的前端打点：后端在流结束前不会把这一轮
 *      写进 run_record，所以本轮由前端按真实到达时刻打点，等流结束
 *      （chat.completed 之前 run 已 StepRunRecordCompleted）再拉一次服务端
 *      数据接管，本地临时记录随之丢弃，不会重复计数。
 *
 * 两条来源都遵守「不虚构」：没观测到的耗时/token 留空，UI 显示占位符。
 */

/** 组装一次请求携带的上下文快照（口径与 composer 的用量估算一致） */
function contextSnapshot(usage: TrajectoryUsageInput): TrajectoryContext {
  return {
    messageCount: usage.messageCount,
    tokens: usage.usedTokens,
    rounds: usage.roundsLimit,
    truncated: usage.truncatedByRounds,
  };
}

interface BeginTurnParams {
  content: string;
  model?: { name: string; provider_name?: string; context_window: number };
  usage: TrajectoryUsageInput;
  /** 历史消息（本轮请求的上下文来源） */
  historyCount: number;
}

export function useTrajectory() {
  /** 服务端历史轮次（权威） */
  const [historyTurns, setHistoryTurns] = useState<TrajectoryTurn[]>([]);
  /** 进行中一轮（前端打点，流结束后被服务端数据接管） */
  const [liveTurn, setLiveTurn] = useState<TrajectoryTurn | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 已请求的会话 id：流结束后用它重拉 */
  const conversationIdRef = useRef<string | null>(null);
  /** 丢弃过期响应（快速切换会话时） */
  const requestSeqRef = useRef(0);
  /** 本地轮次序号（仅用于进行中一轮的 record id） */
  const turnRef = useRef(0);
  /**
   * 进行中一轮的代号：每次开新一轮 / 清空本地打点都自增。
   * refresh 落地时若代号已变，说明期间又发了新消息，不能把新一轮清掉。
   */
  const liveSeqRef = useRef(0);

  /** 当前进行中的记录 id → 记录（用于流式累加与收口） */
  const openRecordsRef = useRef<
    Map<string, { turn: number; startedAt: number }>
  >(new Map());

  /** 拉取服务端轨迹；传入会话 id 并记住它，供流结束后刷新 */
  const load = useCallback(async (conversationId: string | null) => {
    conversationIdRef.current = conversationId;
    const seq = ++requestSeqRef.current;
    if (!conversationId) {
      setHistoryTurns([]);
      setLiveTurn(null);
      setError(null);
      return;
    }
    setLoading(true);
    try {
      const runs = await conversationApi.trajectory({
        conversationId,
        currentSectionOnly: CURRENT_SECTION_ONLY,
      });
      if (seq !== requestSeqRef.current) return;
      setHistoryTurns(runsToTurns(runs));
      setError(null);
    } catch (e) {
      if (seq !== requestSeqRef.current) return;
      setHistoryTurns([]);
      setError(e instanceof Error ? e.message : '轨迹加载失败');
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }, []);

  /** 用记住的会话 id 重拉（流结束后调用） */
  const refresh = useCallback(async () => {
    const id = conversationIdRef.current;
    if (!id) return;
    const seq = ++requestSeqRef.current;
    const liveSeq = liveSeqRef.current;
    try {
      const runs = await conversationApi.trajectory({
        conversationId: id,
        currentSectionOnly: CURRENT_SECTION_ONLY,
      });
      if (seq !== requestSeqRef.current) return;
      setHistoryTurns(runsToTurns(runs));
      // 服务端已接管这一轮，丢弃本地打点的临时副本
      // （期间若又发了新消息，代号会变，此时保留新一轮的本地记录）
      if (liveSeq === liveSeqRef.current) setLiveTurn(null);
      setError(null);
    } catch {
      // 刷新失败保留当前视图（本地那一轮仍在），不打断用户
    }
  }, []);

  // 组件卸载后不再 setState
  useEffect(
    () => () => {
      requestSeqRef.current += 1;
    },
    [],
  );

  const patchLive = useCallback(
    (updater: (turn: TrajectoryTurn) => TrajectoryTurn) => {
      setLiveTurn((prev) => (prev ? updater(prev) : prev));
    },
    [],
  );

  /** 开启新一轮：写入请求行与「用户输入」记录（仅本地，流结束后被服务端接管） */
  const beginTurn = useCallback(
    ({ content, model, usage, historyCount }: BeginTurnParams) => {
      const turnNumber = ++turnRef.current;
      liveSeqRef.current += 1;
      const now = Date.now();
      const contextId = `t${turnNumber}-context`;

      const context: TrajectoryContext = contextSnapshot(usage);
      const modelSnapshot: TrajectoryModel | undefined = model
        ? {
            name: model.name,
            provider: model.provider_name,
            contextWindow: model.context_window,
            // 实时打点拿不到单次输出上限（模型列表接口没带），保持未知
            maxOutputTokens: 0,
          }
        : undefined;

      const records: TrajectoryRecord[] = [];

      // 上下文注入：本轮请求实际携带的历史（不含刚发出的这条用户消息）
      if (historyCount > 0) {
        records.push({
          id: contextId,
          kind: 'context',
          summary:
            `携带最近 ${context.rounds} 轮内的 ${historyCount} 条历史消息` +
            (context.tokens === undefined
              ? ''
              : `（约 ${formatTokens(context.tokens)} tokens）`),
          startedAt: now,
          endedAt: now,
          status: 'complete',
          tabs: [
            {
              key: 'summary',
              label: '概述',
              content: [
                `历史消息：${historyCount} 条`,
                `估算 tokens：${context.tokens}`,
                `轮数上限：最近 ${context.rounds} 轮`,
                context.truncated
                  ? '注意：更早的历史已超出轮数上限，未参与本轮请求'
                  : '全部历史均在轮数上限内',
              ].join('\n'),
            },
            {
              key: 'payload',
              label: '请求参数',
              language: 'json',
              content: JSON.stringify(
                {
                  model: modelSnapshot?.name,
                  provider: modelSnapshot?.provider,
                  history_messages: historyCount,
                  context_rounds: context.rounds,
                  stream: true,
                },
                null,
                2,
              ),
            },
          ],
        });
      }

      records.push({
        id: `t${turnNumber}-user`,
        kind: 'user',
        summary: toSummary(content),
        startedAt: now,
        endedAt: now,
        status: 'complete',
        tabs: [
          { key: 'content', label: '内容', content },
          {
            key: 'meta',
            label: '元信息',
            language: 'json',
            content: JSON.stringify(
              { role: 'user', length: content.length, sent_at: now },
              null,
              2,
            ),
          },
        ],
      });

      setLiveTurn({
        turn: turnNumber,
        request: {
          number: turnNumber,
          startedAt: now,
          status: 'running',
        },
        model: modelSnapshot,
        context,
        records,
      });
      return turnNumber;
    },
    [],
  );

  /** 观测到首个正文/思考 token：记录 TTFT（只记一次） */
  const markFirstToken = useCallback(
    (turnNumber: number) => {
      patchLive((t) =>
        t.turn === turnNumber && t.request.ttftMs === undefined
          ? {
              ...t,
              request: {
                ...t.request,
                ttftMs: Date.now() - t.request.startedAt,
              },
            }
          : t,
      );
    },
    [patchLive],
  );

  /** 开启一条可流式累加的记录（思考 / 助手回复） */
  const openRecord = useCallback(
    (turnNumber: number, kind: TrajectoryKind, label: string) => {
      const id = `t${turnNumber}-${kind}`;
      const now = Date.now();
      openRecordsRef.current.set(id, { turn: turnNumber, startedAt: now });
      patchLive((t) =>
        t.turn === turnNumber
          ? {
              ...t,
              records: [
                ...t.records,
                {
                  id,
                  kind,
                  summary: label,
                  startedAt: now,
                  endedAt: null,
                  status: 'running',
                  tabs: [{ key: 'content', label: '内容', content: '' }],
                },
              ],
            }
          : t,
      );
      return id;
    },
    [patchLive],
  );

  /**
   * 更新一条记录的摘要与正文。
   * 只替换「内容」分页，保留该记录已有的其他分页（如工具的「参数」），
   * 否则 updateRecord 会把 addRecord 写入的分页冲掉。
   */
  const updateRecord = useCallback(
    (turnNumber: number, recordId: string, content: string) => {
      patchLive((t) =>
        t.turn === turnNumber
          ? {
              ...t,
              records: t.records.map((r) => {
                if (r.id !== recordId) return r;
                const others = r.tabs.filter((tab) => tab.key !== 'content');
                return {
                  ...r,
                  summary: toSummary(content) || '生成中…',
                  tabs: [{ key: 'content', label: '内容', content }, ...others],
                };
              }),
            }
          : t,
      );
    },
    [patchLive],
  );

  /** 收口一条记录 */
  const closeRecord = useCallback(
    (
      turnNumber: number,
      recordId: string,
      patch?: {
        status?: TrajectoryStatus;
        /** 覆盖摘要：工具调用这类记录「跑完」后摘要要变（补上状态与耗时） */
        summary?: string;
        /** 外部执行 id（workflow 工具）：流式过程中只有 tool.result 事件带得到 */
        executionId?: string;
        extraTabs?: TrajectoryTab[];
      },
    ) => {
      const open = openRecordsRef.current.get(recordId);
      openRecordsRef.current.delete(recordId);
      patchLive((t) =>
        t.turn === turnNumber
          ? {
              ...t,
              records: t.records.map((r) =>
                r.id === recordId
                  ? {
                      ...r,
                      endedAt: Date.now(),
                      status: patch?.status ?? 'complete',
                      summary: patch?.summary ?? r.summary,
                      executionId: patch?.executionId ?? r.executionId,
                      tabs: patch?.extraTabs
                        ? [...r.tabs, ...patch.extraTabs]
                        : r.tabs,
                    }
                  : r,
              ),
            }
          : t,
      );
      // 记录耗时供调用方读取
      return open ? Date.now() - open.startedAt : null;
    },
    [patchLive],
  );

  /** 追加一条即时记录（工具调用、错误等） */
  const addRecord = useCallback(
    (
      turnNumber: number,
      record: Omit<TrajectoryRecord, 'startedAt'> & { startedAt?: number },
    ) => {
      const now = Date.now();
      const full = {
        startedAt: now,
        endedAt: now,
        ...record,
      } as TrajectoryRecord;
      patchLive((t) =>
        t.turn === turnNumber ? { ...t, records: [...t.records, full] } : t,
      );
    },
    [patchLive],
  );

  /** 收口整轮请求；runId 由 message.completed 事件带回（服务端台账的主键） */
  const endTurn = useCallback(
    (
      turnNumber: number,
      patch: {
        status: TrajectoryStatus;
        usage?: TrajectoryUsage;
        error?: string;
        runId?: string;
      },
    ) => {
      patchLive((t) =>
        t.turn === turnNumber
          ? {
              ...t,
              runId: patch.runId ?? t.runId,
              request: {
                ...t.request,
                endedAt: Date.now(),
                status: patch.status,
                usage: patch.usage,
                error: patch.error,
              },
            }
          : t,
      );
    },
    [patchLive],
  );

  /** 清空本地打点（切换/新建会话、清空上下文时调用；服务端数据由 load 覆盖） */
  const reset = useCallback(() => {
    liveSeqRef.current += 1;
    setLiveTurn(null);
    turnRef.current = 0;
    openRecordsRef.current.clear();
  }, []);

  /**
   * 历史轮次 + 进行中一轮。
   *
   * 两个坑：
   *   1. 本地轮次序号是「本次会话内自增」，与服务端按会话全量算出的轮次号必然
   *      重叠，直接拼接会出现两个「第 1 轮」（React key 也会撞）。所以展示序号
   *      在这里统一按数组下标重排。
   *   2. 流刚结束时刷新可能已经带回这一轮（run_id 命中），此时不再追加本地副本。
   */
  const turns = useMemo(() => {
    const list = [...historyTurns];
    if (liveTurn) {
      const alreadyStored =
        liveTurn.runId !== undefined &&
        list.some((t) => t.runId === liveTurn.runId);
      if (!alreadyStored) list.push(liveTurn);
    }
    return list.map((t, i) => (t.turn === i + 1 ? t : { ...t, turn: i + 1 }));
  }, [historyTurns, liveTurn]);

  /** 台账里可被时间概览投影的记录（拉平，含子记录） */
  const flatRecords = useMemo(() => {
    const list: { turn: number; record: TrajectoryRecord }[] = [];
    for (const t of turns) {
      for (const r of t.records) {
        list.push({ turn: t.turn, record: r });
        for (const child of r.children ?? []) {
          list.push({ turn: t.turn, record: child });
        }
      }
    }
    return list;
  }, [turns]);

  return {
    turns,
    flatRecords,
    loading,
    error,
    load,
    refresh,
    beginTurn,
    markFirstToken,
    openRecord,
    updateRecord,
    closeRecord,
    addRecord,
    endTurn,
    reset,
  };
}
