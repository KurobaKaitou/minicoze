/**
 * 调用轨迹（Trajectory）数据模型。
 *
 * 设计对齐 deepseek-harness 的 trajectory：把一次会话的全部 agent 活动
 * 记成「按轮次组织的事件台账（ledger）」，配一条交互式时间概览。
 *
 * 层级：Turn（一轮对话 = 一次用户发送）→ Request（一次模型请求）→ Record（一条事件记录）
 *
 * 当前实现：由前端在 SSE 流式过程中自行打点组装（后端尚无轨迹接口）。
 * 后端接入后，只需按 §「后端契约」下发事件，前端把 useTrajectory 的
 * 打点来源换成服务端事件即可，本文件的结构体与 UI 均无需改动。
 */
import type { ModelPricing } from '@/service/types';

/** 记录类型（对应台账「事件」列的彩色标签） */
export type TrajectoryKind =
  /** 系统提示词 */
  | 'system'
  /** 上下文注入（参与本轮请求的历史消息） */
  | 'context'
  /** 用户输入 */
  | 'user'
  /** 思考过程 */
  | 'reasoning'
  /** 助手回复 */
  | 'assistant'
  /** 工具 / 工作流调用 */
  | 'tool'
  /** 失败 */
  | 'error';

export type TrajectoryStatus = 'running' | 'complete' | 'error';

/** 记录类型元信息：标签文案与着色 class（CSS 里按 --mc-* 着色） */
export const KIND_META: Record<
  TrajectoryKind,
  { label: string; tone: string }
> = {
  system: { label: '系统', tone: 'neutral' },
  context: { label: '上下文', tone: 'green' },
  user: { label: '用户', tone: 'user' },
  reasoning: { label: '思考', tone: 'violet' },
  assistant: { label: '助手', tone: 'violet' },
  tool: { label: '工具', tone: 'amber' },
  error: { label: '错误', tone: 'error' },
};

/** 检查器里的一页内容 */
export interface TrajectoryTab {
  key: string;
  label: string;
  /** 文本内容（按等宽代码块渲染） */
  content: string;
  /** 语言标记，仅用于展示标签 */
  language?: string;
}

/** 一条事件记录 */
export interface TrajectoryRecord {
  id: string;
  kind: TrajectoryKind;
  /** 台账「内容」列的单行摘要 */
  summary: string;
  /** 开始时刻（unix ms） */
  startedAt: number;
  /** 结束时刻；null / 缺省 = 进行中（不虚构耗时） */
  endedAt?: number | null;
  status: TrajectoryStatus;
  /** 检查器分页 */
  tabs: TrajectoryTab[];
  /** 嵌套子调用（工具的子步骤），在台账中缩进展示 */
  children?: TrajectoryRecord[];
  /**
   * 外部执行 id：workflow 工具的「工作流执行 id」。
   * 有值时检查器里出现「查看工作流执行」入口（内部画布节点下钻）。
   */
  executionId?: string;
}

/** token 用量（后端上报；未上报时为 undefined，UI 显示「未报告」） */
export interface TrajectoryUsage {
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cachedTokens?: number;
}

/** 一次模型请求 */
export interface TrajectoryRequest {
  /** 请求编号，从 1 开始 */
  number: number;
  startedAt: number;
  endedAt?: number | null;
  status: TrajectoryStatus;
  /** 首 token 延迟（ms）；未观测到则为 undefined */
  ttftMs?: number;
  usage?: TrajectoryUsage;
  error?: string;
}

/** 本轮使用的模型快照 */
export interface TrajectoryModel {
  name: string;
  provider?: string;
  /** 上下文上限（0 = 未知） */
  contextWindow: number;
  /** 单次输出上限（0 = 未知） */
  maxOutputTokens: number;
  /**
   * 落库时使用的模型名。模型改名或删除后，name 可能已失真，
   * 这里保留「当时用的名字」用于对照。
   */
  snapshotName?: string;
}

/**
 * 本轮请求携带的上下文快照。
 *
 * tokens 是可选的：服务端快照只存了历史消息的 id/role/时间，没有正文，
 * 因此无法精确计价。只有进行中一轮（前端 SSE 打点）才有估算值。
 * 绝不为了填满字段而编一个数字。
 */
export interface TrajectoryContext {
  /** 参与本轮请求的消息条数 */
  messageCount: number;
  /** 估算 token 数；未估算时为 undefined */
  tokens?: number;
  /** 历史轮数上限 */
  rounds: number;
  /** 是否因轮数上限截断了更早的历史（仅在能判断时给出） */
  truncated?: boolean;
}

/**
 * 轨迹组件对「本轮上下文用量」的最小输入要求。
 *
 * 原本这里直接 import chat 页的 ContextUsage，导致轨迹组件无法脱离
 * 裸模型对话页存在。改为在轨迹侧声明所需的字段子集：任何满足这些字段的
 * 用量对象（IDE 调试面板自己算的、将来别的调用方算的）都能直接传入。
 */
export interface TrajectoryUsageInput {
  /** 上下文内消息条数 */
  messageCount: number;
  /** 参与本轮请求的 token 估算总量 */
  usedTokens: number;
  /** 已启用的对话轮数上限 */
  roundsLimit: number;
  /** 是否已被轮数上限截断 */
  truncatedByRounds: boolean;
}
/** 一轮对话 */
export interface TrajectoryTurn {
  /** 轮次序号，从 1 开始（展示序号，由合并时统一重排） */
  turn: number;
  /**
   * 后端 run_id：服务端轮次自带；进行中一轮在 message.completed 事件里拿到。
   * 用来在流结束后判断「服务端台账是否已经收录了这一轮」。
   */
  runId?: string;
  request: TrajectoryRequest;
  model?: TrajectoryModel;
  context?: TrajectoryContext;
  /** 本轮成本（微美元，run_record 落库快照）；> 0 才在台账展示 */
  cost?: number;
  /** 落库时的定价快照（USD / 1M tokens）；缺省 = 未记录 */
  pricing?: ModelPricing;
  records: TrajectoryRecord[];
}

/** 时间概览的泳道（自上而下） */
export const TIMELINE_LANES: TrajectoryKind[] = [
  'user',
  'context',
  'assistant',
  'tool',
];

/** 泳道中文名（时间概览左侧标签） */
export const LANE_LABEL: Partial<Record<TrajectoryKind, string>> = {
  user: '用户',
  context: '上下文',
  assistant: '助手',
  tool: '工具',
};

/** 时间概览里一条记录对应的色块（reasoning 归入助手泳道） */
export function laneOf(kind: TrajectoryKind): TrajectoryKind {
  if (kind === 'reasoning') return 'assistant';
  if (kind === 'system') return 'context';
  if (kind === 'error') return 'tool';
  return kind;
}

/** 一条记录的可测耗时（未结束返回 null，绝不虚构） */
export function durationOf(record: TrajectoryRecord): number | null {
  if (record.endedAt == null) return null;
  return Math.max(0, record.endedAt - record.startedAt);
}
