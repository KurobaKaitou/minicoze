import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Bubble,
  Prompts,
  Sender,
  Think,
  ThoughtChain,
  Welcome,
} from '@ant-design/x';
import { Button, Spin, Tooltip } from 'antd';
import { CheckCircleOutlined, ClearOutlined } from '@ant-design/icons';
import { StatusTag } from '@/components/StatusTag';
import {
  SSE_EVENTS,
  streamChat,
  appendDelta,
  parseCallIds,
  parseKnowledgeRecallContent,
  parseToolCallExt,
  parseToolCalls,
  toKnowledgeRecall,
} from '@/service/chat';
import type { ToolCallEvent, ToolResultEvent } from '@/service/chat';
import { conversationApi } from '@/service/conversation';
import { genId } from '@/utils/format';
import type {
  BotConfig,
  ChatMessage,
  ChatToolCall,
  DebugMessage,
  KnowledgeCitation,
  ToolCallExt,
} from '@/service/types';
import { toolStepItem } from './ProcessChain';
import { KnowledgeRecallCard } from './KnowledgeRecallCard';
import { MarkdownMessage } from './MarkdownMessage';
import type { TrajectoryTab } from '../trajectory/types';
import type { useTrajectory } from '../trajectory/useTrajectory';

/** 轨迹台账的句柄。由页面持有，对话只往里写，轨迹栏只读它渲染 */
export type TrajectoryApi = ReturnType<typeof useTrajectory>;

interface Props {
  /** 后端 agent_id（雪花 ID 字符串），作为对话归属 */
  agentId: string;
  botName: string;
  emoji: string;
  config: BotConfig;
  /** 台账句柄：每轮的过程写进去，清空上下文时同步重置 */
  traj: TrajectoryApi;
  /**
   * 会话 id 变化（建立 / 恢复 / 失效）时通知页面。
   * 轨迹是独立的一栏，要跟着会话走，所以这个事实由页面持有。
   */
  onConversationIdChange: (id: string | null) => void;
}

/** 工作流执行过程步骤（verbose 事件） */
interface VerboseStep {
  nodeId: string;
  title: string;
  workflow: string;
  status: 'running' | 'succeeded';
}


/** 从 tool.call 事件起一张卡片（此时还没有结果） */
function toolFromCall(d: ToolCallEvent): ChatToolCall {
  return {
    callId: d.tool_call_id ?? '',
    callName: d.call_name ?? '',
    toolName: d.tool_name,
    pluginName: d.plugin_name,
    arguments: d.arguments ?? '',
    status: 'running',
  };
}

/** 把 tool.result 合并回同一张卡片：状态与结果就地更新，不追加第二张 */
function mergeToolResult(tool: ChatToolCall, d: ToolResultEvent): ChatToolCall {
  return {
    ...tool,
    toolName: d.tool_name ?? tool.toolName,
    pluginName: d.plugin_name ?? tool.pluginName,
    status: d.error ? 'fail' : 'success',
    httpStatus: d.status,
    costMs: d.cost_ms,
    result: d.result,
    error: d.error,
  };
}

/**
 * 把过程卡片插到「当前的流式助手气泡」之前。
 *
 * 不能往末尾追加：工具轮次夹在两次 message.delta 之间 —— 模型可能先吐一句
 * 「我查一下」再调工具，工具返回后接着吐最终回答。追加到末尾会让卡片排在
 * 最终回答下面，看起来像「先答完、再调工具」。
 */
function insertBeforeAssistant(
  messages: ChatMessage[],
  assistantId: string,
  card: ChatMessage,
): ChatMessage[] {
  const at = messages.findIndex((m) => m.id === assistantId);
  if (at < 0) return [...messages, card];
  return [...messages.slice(0, at), card, ...messages.slice(at)];
}

/**
 * 轨迹台账的单行摘要。
 *
 * 顺序是刻意的：工具名 → 状态 → 插件名。
 * 台账那一列只有 ~250px，插件名常常是「AI 生成 · 一长串描述」，
 * 把状态排在它后面会被挤掉 —— 而「成了没有」比「哪个插件的」更该被看见。
 *
 * 不带耗时：台账有专门的时间列、时间轴的 tooltip 也自己算，
 * 放进来只会把状态又挤出去一次。
 */
function toolSummary(p: {
  toolName?: string;
  callName?: string;
  pluginName?: string;
  state: 'running' | 'done' | 'failed';
}): string {
  const rawName = p.toolName || p.callName || '工具';
  // 工作流工具的 call name 是 workflow{id}：显示成「工作流 #id」，避免台账里一串裸 ID
  const workflowMatch = /^workflow(\d+)$/.exec(rawName);
  const parts = [workflowMatch ? `工作流 #${workflowMatch[1]}` : rawName];
  parts.push(
    p.state === 'running' ? '调用中…' : p.state === 'failed' ? '失败' : '完成',
  );
  if (p.pluginName) parts.push(p.pluginName);
  return parts.join(' · ');
}

/** 轨迹台账里这张卡片的分页：参数 / 返回 / 元信息 */
function toolTabs(tool: ChatToolCall): TrajectoryTab[] {
  const tabs: TrajectoryTab[] = [
    {
      key: 'arguments',
      label: '参数',
      language: 'json',
      content: tool.arguments || '（模型没给参数）',
    },
  ];
  if (tool.result != null && tool.result !== '') {
    tabs.push({ key: 'result', label: '返回', content: tool.result });
  }
  tabs.push({
    key: 'meta',
    label: '元信息',
    language: 'json',
    content: JSON.stringify(
      {
        call_id: tool.callId,
        call_name: tool.callName,
        tool_name: tool.toolName,
        plugin: tool.pluginName,
        http_status: tool.httpStatus,
        cost_ms: tool.costMs,
      },
      null,
      2,
    ),
  });
  return tabs;
}

/** 把「一条 function_call / tool_response」还原成一张卡片 */
function toolCardFrom(p: {
  id: string;
  callId: string;
  callName: string;
  arguments: string;
  ext: ToolCallExt;
  result?: string;
  hasResult: boolean;
}): ChatMessage {
  return {
    id: p.id,
    role: 'assistant',
    type: 'verbose',
    content: '',
    status: 'completed',
    tool: {
      callId: p.callId,
      callName: p.callName,
      toolName: p.ext.tool_name,
      pluginName: p.ext.plugin,
      arguments: p.arguments,
      // 没配到返回就老实按「运行中」展示，不编一个「成功」出来
      status: !p.hasResult
        ? 'running'
        : p.ext.plugin_status === 'fail'
          ? 'fail'
          : 'success',
      httpStatus: p.ext.status,
      costMs: p.ext.cost_ms,
      result: p.result,
    },
  };
}

/**
 * 某条助手回答对应的召回结果：往上找最近一条召回卡片。
 * 中途撞到用户消息就停 —— 引用只在本轮内成立，不跨轮复用。
 */
function citationsBefore(
  messages: ChatMessage[],
  index: number,
): KnowledgeCitation[] | undefined {
  for (let i = index - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user') return undefined;
    if (m.type === 'verbose' && m.knowledge) return m.knowledge.citations;
  }
  return undefined;
}

/**
 * 把 debug_session 的消息还原成对话项。
 *
 * 工具调用在后端是两条消息（function_call + tool_response），这里合成一张卡片 ——
 * 一次调用在界面上就该是一张卡，不是两条记录。
 * 后端尚未下发 message_type 时（旧版本）走最后的兜底：按纯文本处理，不吞消息。
 */
function buildRestoredMessages(messages: DebugMessage[]): ChatMessage[] {
  // 先按 call_id 索引 tool_response：这样出 function_call 卡片时就知道结果到没到，
  // 不用先画一张「成功」再回头改
  const resultByCallId = new Map<string, DebugMessage>();
  for (const m of messages) {
    if (m.message_type !== 'tool_response') continue;
    const callId = parseToolCallExt(m.ext).call_id;
    if (callId) resultByCallId.set(callId, m);
  }

  const out: ChatMessage[] = [];
  /** 已经随 function_call 出过卡的 call_id，避免 tool_response 再出一张 */
  const emitted = new Set<string>();

  for (const m of messages) {
    if (m.message_type === 'function_call') {
      const calls = parseToolCalls(m.content);
      if (calls.length === 0) {
        // Content 解析不出来（老数据 / 坏 JSON）：退回 ext.call_ids，
        // 至少把卡片占住 —— 这行消息不该被静默吞掉
        for (const callId of parseCallIds(m.ext)) {
          const resp = resultByCallId.get(callId);
          out.push(
            toolCardFrom({
              id: `tool-${m.message_id}-${callId}`,
              callId,
              callName: '',
              arguments: '',
              ext: parseToolCallExt(resp?.ext),
              result: resp?.content,
              hasResult: resp !== undefined,
            }),
          );
          emitted.add(callId);
        }
        continue;
      }
      // 一条 function_call 可能带多个调用（模型一轮里同时调好几个工具）
      for (const [i, call] of calls.entries()) {
        const callId = call.id ?? '';
        const resp = callId ? resultByCallId.get(callId) : undefined;
        out.push(
          toolCardFrom({
            id: `tool-${m.message_id}-${callId || String(i)}`,
            callId,
            callName: call.function?.name ?? '',
            arguments: call.function?.arguments ?? '',
            ext: parseToolCallExt(resp?.ext),
            result: resp?.content,
            hasResult: resp !== undefined,
          }),
        );
        if (callId) emitted.add(callId);
      }
      continue;
    }

    if (m.message_type === 'knowledge') {
      // 召回卡片正文是 JSON：解析不了（老数据 / 坏数据）就跳过，
      // 不占位也不让整页崩
      const recall = parseKnowledgeRecallContent(m.content);
      if (recall) {
        out.push({
          id: m.message_id,
          role: 'assistant',
          type: 'verbose',
          content: '',
          status: 'completed',
          knowledge: recall,
        });
      }
      continue;
    }

    if (m.message_type === 'tool_response') {
      const ext = parseToolCallExt(m.ext);
      const callId = ext.call_id ?? '';
      if (callId && emitted.has(callId)) continue; // 已经随 function_call 出过卡
      out.push(
        toolCardFrom({
          id: `tool-${m.message_id}`,
          callId,
          callName: '',
          arguments: '',
          ext,
          result: m.content,
          hasResult: true,
        }),
      );
      continue;
    }

    out.push({
      id: m.message_id,
      role: m.role,
      type: 'answer',
      content: m.content,
      status: 'completed',
      ...(m.reasoning_content ? { reasoning: m.reasoning_content } : {}),
    });
  }
  return out;
}


/**
 * 对话栏：与「调用轨迹」并排的实时测试区。
 *
 * - 正文复用 MarkdownMessage（GFM + 代码高亮）。
 * - 思考过程（reasoning）用 <Think> 折叠块承载，流式累加。
 * - 工作流执行过程（verbose）作为回答前的过程卡片展示。
 * - 每一轮的执行过程同时写入页面持有的轨迹台账（traj）。
 */
export function DebugChat({
  agentId,
  botName,
  emoji,
  config,
  traj,
  onConversationIdChange,
}: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [verboseSteps, setVerboseSteps] = useState<VerboseStep[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  /** 历史恢复中（进面板时查调试会话），恢复完成前禁用输入 */
  const [restoring, setRestoring] = useState(true);

  /**
   * 没选模型不能对话：后端建会话时取不到模型会直接失败，
   * 但界面上的「用户提问 + 助手回复」两条气泡已经先插进去了 ——
   * 结果留下一段永远空着的假对话。所以发送入口一律前置置灰。
   */
  const noModel = !config.model_id?.trim();
  /**
   * 调试会话 id：挂载时从 debug_session 恢复；首轮对话由后端在
   * conversation.chat.created 事件回传。null 表示「还没有会话」。
   */
  const convIdRef = useRef<string | null>(null);

  /**
   * 流的代次：每次发送 +1，切 agent / 组件卸载时也 +1。
   * 回调只在自己仍是「最新那一代」时才写 state 与轨迹，
   * 否则切走后旧流还会往列表里塞消息、把新一轮的轨迹覆盖掉。
   */
  const streamSeqRef = useRef(0);
  /** 在途流的取消句柄：作废代次时顺带 abort，旧连接不再在后台白跑 */
  const streamAbortRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      // 卸载即作废所有在途流（含 abort 连接本身）
      streamSeqRef.current += 1;
      streamAbortRef.current?.abort();
    },
    [],
  );

  // 进入面板时恢复调试上下文：后端按 (user, agent) 返回调试会话与近期消息。
  // 刷新/重进后不再出现「UI 空白但模型带着旧历史」的错位；失败则静默按新会话处理。
  useEffect(() => {
    let cancelled = false;
    // 换 agent 的第一时间就断开旧会话：否则新的 debug_session 回来之前（或请求失败时），
    // 用户一发送就会带着上一个 agent 的 conversation_id 继续聊
    convIdRef.current = null;
    streamSeqRef.current += 1; // 旧 agent 的在途流也一并作废
    streamAbortRef.current?.abort();
    // setState 放进微任务,避免在 effect 内同步 setState(级联渲染反模式)
    Promise.resolve().then(() => {
      if (cancelled) return;
      setRestoring(true);
      setMessages([]);
      onConversationIdChange(null);
    });
    conversationApi
      .getDebugSession(agentId)
      .then((session) => {
        if (cancelled) return;
        const id =
          session.conversation_id && session.conversation_id !== '0'
            ? session.conversation_id
            : null;
        convIdRef.current = id;
        // 会话真相交给页面：轨迹栏要靠它决定拉哪份台账
        onConversationIdChange(id);
        setMessages(buildRestoredMessages(session.messages));
      })
      .catch(() => {
        // 接口异常时按无历史处理,不阻塞对话主链路
        if (!cancelled) onConversationIdChange(null);
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });
    return () => {
      cancelled = true;
    };
    // onConversationIdChange 由页面用 useCallback 稳定，无需进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);

  const send = async (text: string) => {
    const content = text.trim();
    // 没选模型时发送必然失败，而气泡已经先插进列表了 —— 在入口拦住
    if (!content || streaming || noModel) return;
    setInput('');

    const asstId = genId();
    setMessages((prev) => [
      ...prev,
      {
        id: genId(),
        role: 'user',
        type: 'answer',
        content,
        status: 'completed',
      },
      {
        id: asstId,
        role: 'assistant',
        type: 'answer',
        content: '',
        status: 'streaming',
      },
    ]);
    setVerboseSteps([]);
    setStreaming(true);
    // 本次流的代次：切 agent / 卸载后再回来的回调直接丢弃
    const mySeq = (streamSeqRef.current += 1);
    // 本轮的取消句柄：被新一轮/切 agent/卸载取代时中断连接
    const controller = new AbortController();
    streamAbortRef.current = controller;

    // ── 轨迹打点：开启本轮 ──
    // 智能体对话的模型与上下文由 agent 配置决定，这里不传 model/usage，
    // 轨迹侧会按「未知」渲染（不虚构数字）。
    const turnNumber = traj.beginTurn({
      content,
      usage: {
        messageCount: 0,
        usedTokens: 0,
        roundsLimit: 0,
        truncatedByRounds: false,
      },
      historyCount: 0,
    });
    let assistantId: string | null = null;
    let reasoningId: string | null = null;
    let firstTokenSeen = false;
    /** 流式累加缓冲：轨迹记录需要全文，不能只依赖 setState 的回调时序 */
    let reasoningText = '';
    let assistantText = '';
    /** 整轮是否失败（用于统一收口轨迹记录状态） */
    let failed = false;
    /** 后端 run_id：流中途由 message.completed / reasoning.completed 事件带回 */
    let liveRunId: string | undefined;

    try {
      // 首轮按 agent_id 起会话（后端据 agent 配置建会话并在 chat.created 回传 id）；
      // 后续轮次复用该 conversation_id，历史才连得上。
      // draft_mode: true —— 调试面板始终读草稿，IDE 里的改动立即生效。
      const streamParams = convIdRef.current
        ? { conversation_id: convIdRef.current, content, draft_mode: true }
        : { agent_id: agentId, content, draft_mode: true };
      await streamChat(streamParams, (event, data) => {
        // 已经被后来的一轮（或切 agent / 卸载）取代：这条流的事件一律丢弃，
        // 否则会往新会话里塞旧消息、把新一轮的轨迹覆盖掉
        if (mySeq !== streamSeqRef.current) return;
        const d = data as {
          conversation_id?: string;
          content?: string;
          reasoning?: string;
          msg?: string;
          node_id?: string;
          title?: string;
          workflow?: string;
          run_id?: string;
        };
        if (event === SSE_EVENTS.CHAT_CREATED) {
          // 后端据 agent_id 建好会话后回传 id：缓存下来，后续轮次复用它才连得上历史
          if (d.conversation_id) {
            convIdRef.current = d.conversation_id;
            // 通知页面：轨迹栏据此改为拉这条会话的台账
            onConversationIdChange(d.conversation_id);
          }
        } else if (event === SSE_EVENTS.MESSAGE_DELTA && d.content) {
          if (!firstTokenSeen) {
            firstTokenSeen = true;
            traj.markFirstToken(turnNumber);
          }
          setMessages((prev) => appendDelta(prev, asstId, d.content ?? ''));
          assistantText += d.content;
          if (assistantId === null) {
            assistantId = traj.openRecord(
              turnNumber,
              'assistant',
              '正在生成回复…',
            );
          }
          traj.updateRecord(turnNumber, assistantId, assistantText);
        } else if (event === SSE_EVENTS.REASONING_DELTA && d.content) {
          if (!firstTokenSeen) {
            firstTokenSeen = true;
            traj.markFirstToken(turnNumber);
          }
          reasoningText += d.content;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstId
                ? { ...m, reasoning: (m.reasoning ?? '') + (d.content ?? '') }
                : m,
            ),
          );
          if (reasoningId === null) {
            reasoningId = traj.openRecord(turnNumber, 'reasoning', '正在思考…');
          }
          traj.updateRecord(turnNumber, reasoningId, reasoningText);
        } else if (
          event === SSE_EVENTS.REASONING_COMPLETED &&
          d.reasoning != null
        ) {
          reasoningText = d.reasoning;
          if (d.run_id) liveRunId = d.run_id;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstId ? { ...m, reasoning: d.reasoning } : m,
            ),
          );
          if (reasoningId === null) {
            reasoningId = traj.openRecord(turnNumber, 'reasoning', '思考');
          }
          traj.updateRecord(turnNumber, reasoningId, reasoningText);
          traj.closeRecord(turnNumber, reasoningId);
        } else if (event === SSE_EVENTS.KNOWLEDGE_RECALL) {
          // 召回结果在这轮答案之前到：先落一张折叠卡片，正文随后照常追加。
          // 用 verbose 而不是 answer —— 这不是模型说的话，是「系统查到了什么」。
          const recall = toKnowledgeRecall(d);
          if (recall) {
            setMessages((prev) =>
              insertBeforeAssistant(prev, asstId, {
                id: `kb-${genId()}`,
                role: 'assistant',
                type: 'verbose',
                content: '',
                status: 'completed',
                knowledge: recall,
              }),
            );
          }
        } else if (event === SSE_EVENTS.TOOL_CALL) {
          const tool = toolFromCall(d as ToolCallEvent);
          const cardId = `tool-${tool.callId || genId()}`;
          setMessages((prev) =>
            insertBeforeAssistant(prev, asstId, {
              id: cardId,
              role: 'assistant',
              type: 'verbose',
              content: '',
              status: 'completed',
              tool,
            }),
          );
          // 轨迹：一次调用 = 一条记录。结果未到 → endedAt 留空，
          // 时间轴上只画起点、不虚构跨度（与工作流节点同一套规矩）
          traj.addRecord(turnNumber, {
            id: cardId,
            kind: 'tool',
            summary: toolSummary({
              toolName: tool.toolName,
              callName: tool.callName,
              pluginName: tool.pluginName,
              state: 'running',
            }),
            endedAt: null,
            status: 'running',
            tabs: toolTabs(tool),
          });
        } else if (event === SSE_EVENTS.TOOL_RESULT) {
          const r = d as ToolResultEvent;
          const cardId = `tool-${r.tool_call_id ?? ''}`;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === cardId && m.tool
                ? { ...m, tool: mergeToolResult(m.tool, r) }
                : m,
            ),
          );
          const failed = Boolean(r.error);
          // 轨迹收口：补上终点时刻与结果分页
          traj.closeRecord(turnNumber, cardId, {
            status: failed ? 'error' : 'complete',
            // workflow 工具：执行 id 让「检查器」里能下钻看内部画布节点
            executionId: r.ref_id,
            summary: toolSummary({
              toolName: r.tool_name,
              callName: r.call_name,
              pluginName: r.plugin_name,
              state: failed ? 'failed' : 'done',
            }),
            extraTabs: [
              ...(r.error
                ? [{ key: 'error', label: '失败原因', content: r.error }]
                : []),
              ...(r.result != null
                ? [
                    {
                      key: 'result',
                      label: '返回',
                      content: r.result || '（空返回）',
                    },
                  ]
                : []),
              {
                key: 'meta',
                label: '元信息',
                language: 'json',
                content: JSON.stringify(
                  {
                    call_id: r.tool_call_id,
                    call_name: r.call_name,
                    tool_name: r.tool_name,
                    plugin: r.plugin_name,
                    http_status: r.status,
                    cost_ms: r.cost_ms,
                    execution_id: r.ref_id,
                  },
                  null,
                  2,
                ),
              },
            ],
          });
        } else if (event === 'workflow.node.started') {
          setVerboseSteps((prev) => [
            ...prev.filter((s) => s.nodeId !== d.node_id),
            {
              nodeId: d.node_id ?? '',
              title: d.title ?? '',
              workflow: d.workflow ?? '',
              status: 'running',
            },
          ]);
          // 工作流节点作为「工具」记录进入台账：这一栏回答的就是
          // 「插件 / 知识库 / 数据库 什么时候被调用」
          const toolId = `t${turnNumber}-tool-${d.node_id ?? 'node'}`;
          traj.addRecord(turnNumber, {
            id: toolId,
            kind: 'tool',
            summary: `${d.workflow ? `${d.workflow} · ` : ''}${d.title ?? d.node_id ?? '节点'} 开始执行`,
            endedAt: null,
            status: 'running',
            tabs: [
              {
                key: 'payload',
                label: '参数',
                language: 'json',
                content: JSON.stringify(
                  { node_id: d.node_id, title: d.title, workflow: d.workflow },
                  null,
                  2,
                ),
              },
            ],
          });
        } else if (event === 'workflow.node.succeeded') {
          setVerboseSteps((prev) =>
            prev.map((s) =>
              s.nodeId === d.node_id ? { ...s, status: 'succeeded' } : s,
            ),
          );
          const toolId = `t${turnNumber}-tool-${d.node_id ?? 'node'}`;
          traj.closeRecord(turnNumber, toolId);
          traj.updateRecord(
            turnNumber,
            toolId,
            `${d.title ?? d.node_id ?? '节点'} 执行完成`,
          );
        } else if (event === SSE_EVENTS.MESSAGE_COMPLETED) {
          // completed 可能带回空串（纯工具轮次很常见）：非空才覆盖，
          // 否则会把已经流式拼出来的正文清空
          if (d.content) assistantText = d.content;
          if (d.run_id) liveRunId = d.run_id;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstId
                ? {
                    ...m,
                    content: assistantText || m.content,
                    status: 'completed',
                  }
                : m,
            ),
          );
          if (assistantId === null) {
            assistantId = traj.openRecord(
              turnNumber,
              'assistant',
              assistantText,
            );
          }
          traj.updateRecord(turnNumber, assistantId, assistantText);
        } else if (event === SSE_EVENTS.CHAT_FAILED) {
          // 记下失败：finally 里的轨迹收口靠这个标记决定 error / complete
          failed = true;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === asstId
                ? { ...m, status: 'failed', error: d.msg ?? '' }
                : m,
            ),
          );
          traj.addRecord(turnNumber, {
            id: `t${turnNumber}-error`,
            kind: 'error',
            summary: '对话失败',
            status: 'error',
            tabs: [
              {
                key: 'error',
                label: '错误',
                content: String(d.msg ?? d.content ?? '服务端返回失败事件'),
              },
            ],
          });
        }
      }, controller.signal);
      // 兜底：流正常结束但没有收到 completed 事件（仅当本轮仍是最新代次）
      if (mySeq === streamSeqRef.current) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === asstId && m.status === 'streaming'
              ? { ...m, status: 'completed' }
              : m,
          ),
        );
      }
    } catch {
      // abort（主动取消）不标记失败：气泡保持现状即可
      if (!controller.signal.aborted && mySeq === streamSeqRef.current) {
        setMessages((prev) =>
          prev.map((m) => (m.id === asstId ? { ...m, status: 'failed' } : m)),
        );
      }
      failed = true;
    } finally {
      if (mySeq !== streamSeqRef.current) {
        // 本轮已被作废（新一轮发送 / 切 agent / 卸载）：
        // 绝不能碰 setStreaming/消息列表——否则旧流收尾会解锁新一轮输入、造成双流并发；
        // 只把自己这轮的轨迹记录收口成中断，避免留下永远开着的记录
        if (reasoningId !== null) traj.closeRecord(turnNumber, reasoningId);
        if (assistantId !== null) {
          traj.closeRecord(turnNumber, assistantId, { status: 'error' });
        }
        traj.endTurn(turnNumber, { status: 'error', runId: liveRunId });
      } else {
        setStreaming(false);

        // ── 轨迹收口：关掉仍打开的记录，再结算整轮请求 ──
        // 思考先于正文结束，但若流中断未收到 reasoning_completed 也要收口
        if (reasoningId !== null) traj.closeRecord(turnNumber, reasoningId);
        if (assistantId !== null) {
          traj.closeRecord(turnNumber, assistantId, {
            status: failed ? 'error' : 'complete',
          });
        }
        traj.endTurn(turnNumber, {
          status: failed ? 'error' : 'complete',
          runId: liveRunId,
        });
        // 流已结束：后端在此之前已把本轮 run 落库，重拉一次让服务端数据接管这一轮
        void traj.refresh();
      }
    }
  };

  /**
   * 清除上下文：已有会话时滚新 section（后端 O(1)），否则下次发送重开一个调试会话。
   *
   * 关键顺序：必须等 clearHistory 成功后再重拉轨迹 —— 两者并发时，
   * 轨迹请求可能在清空落库前就返回旧 section 的数据，UI 会残留已清空的轮次。
   */
  const clearContext = () => {
    if (streaming) return;
    const conversationId = convIdRef.current;
    setMessages([]);
    setVerboseSteps([]);
    // 本地打点先丢掉：清空后轮次应从第 1 轮重新计数
    traj.reset();
    if (!conversationId) return;
    conversationApi
      .clearHistory(conversationId)
      .then(() => {
        // 清空已落库，此时重拉才能拿到新 section（空台账）
        void traj.load(conversationId);
      })
      .catch(() => {
        // 会话可能已被删除：下次发送按 agent_id 重开
        convIdRef.current = null;
        // 会话没了，轨迹也应清空，不能留着旧会话的台账
        onConversationIdChange(null);
      });
  };

  const showGreeting = !restoring && messages.length === 0;
  const showVerbose = verboseSteps.length > 0;

  // 输入 / 唤起快捷指令
  const commands = (config.shortcut_commands ?? []).filter((c) =>
    c.name.trim(),
  );
  const showCommandMenu = input.startsWith('/') && commands.length > 0;
  const commandKeyword = input.slice(1).toLowerCase();
  const filteredCommands = commands.filter((c) =>
    c.name.toLowerCase().includes(commandKeyword),
  );

  const suggested = config.suggested_questions.filter((q) => q.trim());

  /** 组装消息列表项（Bubble.List.items） */
  const items = useMemo(() => {
    const list: {
      key: string;
      role: string;
      content: ReactNode;
    }[] = [];

    for (const [i, m] of messages.entries()) {
      // 过程卡片（工具调用 / 知识库召回）：不是「谁说的话」，是「系统干了什么」，
      // 所以既不套用户气泡也不套助手气泡，单列一行
      if (m.type === 'verbose' && m.tool) {
        list.push({
          key: m.id,
          role: 'tool',
          content: (
            <ThoughtChain
              className="tool-chain"
              defaultExpandedKeys={[]}
              items={[toolStepItem(m.tool)]}
            />
          ),
        });
        continue;
      }
      if (m.type === 'verbose' && m.knowledge) {
        list.push({
          key: m.id,
          role: 'knowledge',
          content: <KnowledgeRecallCard recall={m.knowledge} />,
        });
        continue;
      }
      if (m.role === 'user') {
        list.push({ key: m.id, role: 'user', content: m.content });
        continue;
      }
      const streamingNow = m.status === 'streaming';
      const hasVerbose = showVerbose && streamingNow;
      const isThinking = streamingNow && !m.content && m.reasoning;
      const isWaitingWorkflow =
        streamingNow && !m.content && !m.reasoning && showVerbose;
      const failed = m.status === 'failed';

      list.push({
        key: m.id,
        role: 'assistant',
        content: (
          <div className="mc-assistant-content">
            {hasVerbose && verboseSteps.length > 0 && (
              <Think
                loading={verboseSteps.some((s) => s.status === 'running')}
                title={`工作流执行过程 · ${verboseSteps[0]?.workflow ?? ''}`}
                className="mc-think"
                defaultExpanded
              >
                <div className="verbose-steps">
                  {verboseSteps.map((s) => (
                    <div key={s.nodeId} className="verbose-step">
                      {s.status === 'succeeded' ? (
                        <CheckCircleOutlined
                          style={{ color: 'var(--mc-primary)' }}
                        />
                      ) : (
                        <span className="verbose-step-dot" />
                      )}
                      <span>{s.title}</span>
                      {s.status === 'running' && (
                        <span style={{ marginLeft: 'auto' }}>
                          <StatusTag dot tone="info">
                            执行中
                          </StatusTag>
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </Think>
            )}
            {isThinking ? (
              <div className="mc-thinking-row">
                <Think loading title="思考过程" className="mc-think">
                  <MarkdownMessage content={m.reasoning ?? ''} />
                </Think>
              </div>
            ) : m.reasoning ? (
              <Think
                title="思考过程"
                className="mc-think"
                defaultExpanded={false}
              >
                <MarkdownMessage content={m.reasoning ?? ''} />
              </Think>
            ) : null}
            {m.content ? (
              <MarkdownMessage
                content={m.content}
                citations={citationsBefore(messages, i)}
              />
            ) : isWaitingWorkflow ? (
              <span className="text-tertiary">执行工作流中…</span>
            ) : streamingNow ? (
              <span className="text-tertiary">思考中…</span>
            ) : failed ? (
              <span className="text-danger">
                {m.error || '回复失败，请重试'}
              </span>
            ) : null}
          </div>
        ),
      });
    }
    return list;
  }, [messages, verboseSteps, showVerbose]);

  const bgStyle =
    config.chat_background && /^#[0-9a-fA-F]{3,8}$/.test(config.chat_background)
      ? { background: config.chat_background }
      : undefined;

  return (
    <div className="debug-chat">
      <div className="debug-chat-body" style={bgStyle}>
        {restoring ? (
          <div className="debug-chat-loading">
            <Spin description="正在恢复调试上下文…" />
          </div>
        ) : showGreeting ? (
          <div className="debug-welcome">
            <Welcome
              variant="borderless"
              icon={
                <span className="mc-avatar-emoji mc-avatar-lg">{emoji}</span>
              }
              title={`你好，我是 ${botName}`}
              description={
                config.opening_statement.trim() ? (
                  <MarkdownMessage content={config.opening_statement} />
                ) : (
                  `输入消息开始与「${botName}」对话。`
                )
              }
            />
            {suggested.length > 0 && (
              <Prompts
                wrap
                className="debug-welcome-prompts"
                items={suggested.map((q, i) => ({
                  key: String(i),
                  icon: '💬',
                  label: q,
                  // 没选模型时不可点：否则文案进了输入框、气泡也插了，后端却必然失败
                  disabled: noModel,
                }))}
                onItemClick={(info) => send(info.data.label as string)}
              />
            )}
          </div>
        ) : (
          <Bubble.List
            autoScroll
            className="mc-bubble-list"
            items={items}
            role={{
              assistant: {
                placement: 'start',
                // 底色由 CSS 按方位给：助手中性浅底、用户品牌浅紫 ——
                // 「谁在说」靠底色 + 左右对齐区分，两块气泡不再同色
                avatar: <span className="mc-avatar-emoji">{emoji}</span>,
              },
              user: {
                placement: 'end',
                variant: 'filled',
              },
              tool: {
                placement: 'start',
                variant: 'borderless',
                // 复用助手的头像槽位：这样卡片和上下的助手正文左对齐。
                // 省掉它卡片会顶到最左边，和消息列错开一格。
                avatar: (
                  <span className="mc-avatar-emoji mc-avatar-tool">🛠</span>
                ),
              },
              knowledge: {
                placement: 'start',
                variant: 'borderless',
                // 和工具卡同一族的图标槽位：卡片左边对齐助手正文
                avatar: (
                  <span className="mc-avatar-emoji mc-avatar-tool">📚</span>
                ),
              },
            }}
          />
        )}
      </div>

      <div className="debug-chat-footer">
        {showCommandMenu && filteredCommands.length > 0 && (
          <div className="command-menu">
            {filteredCommands.map((c) => (
              <div
                key={c.name}
                className="command-menu-item"
                onClick={() => {
                  const text = c.content.trim() || `/${c.name}`;
                  setInput('');
                  send(text);
                }}
              >
                <b>/{c.name}</b>
                <span className="command-menu-desc">
                  {c.description || c.content.slice(0, 40)}
                </span>
              </div>
            ))}
          </div>
        )}
        <Sender
          value={input}
          onChange={setInput}
          onSubmit={(msg) => send(msg)}
          loading={streaming}
          disabled={restoring || noModel}
          placeholder={
            restoring
              ? '正在恢复对话…'
              : noModel
                ? '请先选择模型（左栏）'
                : streaming
                  ? '回复中…'
                  : '输入消息测试'
          }
          submitType="enter"
          autoSize={{ minRows: 1, maxRows: 4 }}
          footer={
            <ClearContextButton
              onClick={clearContext}
              disabled={streaming || messages.length === 0}
            />
          }
        />
      </div>
    </div>
  );
}

/** 输入区底部的次要操作：清空上下文。放在 footer 而不是头部，避免抢视线 */
function ClearContextButton({
  onClick,
  disabled,
}: {
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <span className="chat-input-hint">
      <Tooltip title="清空上下文会滚出新分节，历史仍保留">
        <Button
          type="text"
          size="small"
          icon={<ClearOutlined />}
          disabled={disabled}
          onClick={onClick}
          className="chat-clear-btn"
        >
          清空上下文
        </Button>
      </Tooltip>
    </span>
  );
}

export default DebugChat;
