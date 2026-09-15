import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { conversationApi } from '@/service/conversation';
import type {
  ChatMessage,
  Conversation,
  ConversationMessage,
  ModelInfo,
} from '@/service/types';

/** 每条消息的粗略 token 开销（正文 + 角色标记），用于上下文占用估算 */
const PER_MESSAGE_OVERHEAD = 4;
/** 历史回溯上限：优先按 token 预算裁剪，上限兜底避免一次拉全量 */
const HISTORY_FETCH_LIMIT = 200;

/** 粗略 token 估算：CJK 约 1 token/字，其余约 1 token/4 字符（对齐 coze 的启发式口径） */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x2e80 && code <= 0x9fff) cjk += 1;
    else if (code >= 0xac00 && code <= 0xd7af) cjk += 1;
    else if (code >= 0xf900 && code <= 0xfaff) cjk += 1;
  }
  const rest = text.length - cjk;
  return Math.ceil(cjk + rest / 4);
}

/** 助手消息的思考过程同样占用上下文预算 */
function messageTokens(m: ChatMessage): number {
  return (
    estimateTokens(m.content) +
    estimateTokens(m.reasoning ?? '') +
    PER_MESSAGE_OVERHEAD
  );
}

export interface ContextUsage {
  /** 参与本轮请求的 token 估算总量 */
  usedTokens: number;
  /** 模型上下文上限（0 = 未知，此时不展示占用率） */
  contextWindow: number;
  /** 已用百分比，0~100 取整；contextWindow 未知时为 0 */
  percent: number;
  /** 上下文内消息条数 */
  messageCount: number;
  /** 已启用的对话轮数上限（用于展示口径说明） */
  roundsLimit: number;
  /** 是否已被轮数上限截断（提示用户更早的历史不再参与） */
  truncatedByRounds: boolean;
}

interface UseChatComposerOptions {
  /** 已启用的模型列表（会话只对启用模型开放） */
  models: ModelInfo[];
  /** 历史回溯轮数（与后端 chat.AssembleHistory 的 historyRounds 对齐） */
  roundsLimit?: number;
  /** 消息已变更的提示：外部（如清空上下文）改动 messages 后触发重算 */
  onError?: (msg: string) => void;
}

/**
 * 对话页的「会话 + 消息」状态机。
 * 把会话列表、当前会话、消息、发送中的流式状态集中在一处，
 * 让页面组件只负责渲染（模型选择与上下文用量都收敛到 composer 内）。
 */
export function useChatComposer({
  models,
  roundsLimit = 10,
  onError,
}: UseChatComposerOptions) {
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [conv, setConv] = useState<Conversation | null>(null);
  /** 新会话（尚未创建）选定的模型；已有会话的模型绑定以 conv.model_id 为准 */
  const [draftModelId, setDraftModelId] = useState<string | undefined>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  /** 程序内创建会话后跳过一次历史拉取（避免覆盖刚发出的消息） */
  const skipHistoryRef = useRef(false);
  /** 每个会话的草稿：切会话不丢正在输入的内容 */
  const draftsRef = useRef<Map<string, string>>(new Map());
  /** 供回调读取当前会话，避免把 conv 对象放进依赖导致回调频繁重建 */
  const convRef = useRef<Conversation | null>(null);
  useEffect(() => {
    convRef.current = conv;
  }, [conv]);

  const refreshConvs = useCallback(() => {
    conversationApi
      .list()
      .then(setConvs)
      .catch(() => setConvs([]));
  }, []);

  useEffect(() => {
    refreshConvs();
  }, [refreshConvs]);

  // 首次进入：自动选中最近的会话（列表已按更新时间倒序），避免落地即空屏
  const autoPickedRef = useRef(false);
  useEffect(() => {
    if (autoPickedRef.current || convs.length === 0) return;
    autoPickedRef.current = true;
    setConv((cur) => cur ?? convs[0]);
  }, [convs]);

  // 切会话 → 拉历史消息
  useEffect(() => {
    if (skipHistoryRef.current) {
      skipHistoryRef.current = false;
      return;
    }
    if (!conv) {
      // 清空走微任务，绕开同步 setState-in-effect 限制
      void Promise.resolve().then(() => setMessages([]));
      return;
    }
    let cancelled = false;
    conversationApi
      .messages(conv.conversation_id, HISTORY_FETCH_LIMIT)
      .then((list: ConversationMessage[]) => {
        if (cancelled) return;
        setMessages(
          list.map((m) => ({
            id: m.message_id,
            role: m.role,
            type: 'answer' as const,
            content: m.content,
            reasoning: m.reasoning_content || undefined,
            status: 'completed' as const,
          })),
        );
      })
      .catch(() => {
        if (!cancelled) setMessages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [conv]);

  // 切换会话时换回该会话自己的草稿
  const conversationId = conv?.conversation_id;
  useEffect(() => {
    setInput(draftsRef.current.get(conversationId ?? '') ?? '');
  }, [conversationId]);

  const updateInput = useCallback(
    (value: string) => {
      setInput(value);
      draftsRef.current.set(conv?.conversation_id ?? '', value);
    },
    [conv?.conversation_id],
  );

  const activeModel = useMemo(
    () => models.find((m) => m.model_id === (conv?.model_id ?? draftModelId)),
    [models, conv?.model_id, draftModelId],
  );

  /** 创建会话；返回 null 表示失败（已提示） */
  const createConv = useCallback(async (): Promise<Conversation | null> => {
    const modelId = draftModelId ?? models[0]?.model_id;
    if (!modelId) {
      onError?.('请先在「模型服务」添加并启用模型');
      return null;
    }
    try {
      const c = await conversationApi.create({ model_id: modelId });
      setConvs((prev) => [c, ...prev]);
      skipHistoryRef.current = true;
      setConv(c);
      return c;
    } catch (e) {
      onError?.(e instanceof Error ? e.message : '创建会话失败');
      return null;
    }
  }, [draftModelId, models, onError]);

  const removeConv = useCallback(
    async (conversationId: string) => {
      try {
        await conversationApi.remove(conversationId);
        setConvs((prev) =>
          prev.filter((c) => c.conversation_id !== conversationId),
        );
        draftsRef.current.delete(conversationId);
        setConv((cur) =>
          cur?.conversation_id === conversationId ? null : cur,
        );
      } catch (e) {
        onError?.(e instanceof Error ? e.message : '删除失败');
      }
    },
    [onError],
  );

  /** 中途换模型：乐观更新会话绑定，下一条消息生效（历史保留）；失败回滚 */
  const switchModel = useCallback(
    async (modelId: string) => {
      // 新会话（尚未创建）：只改草稿选择，创建时生效
      const current = convRef.current;
      if (!current) {
        setDraftModelId(modelId);
        return;
      }
      if (current.model_id === modelId) return;
      const prevModelId = current.model_id;
      const conversationId = current.conversation_id;
      setConv((cur) => (cur ? { ...cur, model_id: modelId } : cur));
      setConvs((prev) =>
        prev.map((c) =>
          c.conversation_id === conversationId
            ? { ...c, model_id: modelId }
            : c,
        ),
      );
      try {
        await conversationApi.updateModel({
          conversation_id: conversationId,
          model_id: modelId,
        });
      } catch (e) {
        setConv((cur) => (cur ? { ...cur, model_id: prevModelId } : cur));
        setConvs((prev) =>
          prev.map((c) =>
            c.conversation_id === conversationId
              ? { ...c, model_id: prevModelId }
              : c,
          ),
        );
        onError?.(e instanceof Error ? e.message : '切换模型失败');
      }
    },
    [onError],
  );

  /** 首条消息后本地改名（会话名取消息前 20 字），避免整表刷新 */
  const renameConv = useCallback((conversationId: string, name: string) => {
    setConvs((prev) =>
      prev.map((c) => (c.conversation_id === conversationId ? { ...c, name } : c)),
    );
    setConv((cur) =>
      cur && cur.conversation_id === conversationId ? { ...cur, name } : cur,
    );
  }, []);

  /**
   * 清空上下文：后端滚出新 section（O(1)），旧消息归档不删除。
   * 返回是否成功 —— 调用方据此决定要不要重拉轨迹、要不要提示成功。
   */
  const clearHistory = useCallback(async (): Promise<boolean> => {
    if (!conv || streaming) return false;
    try {
      await conversationApi.clearHistory(conv.conversation_id);
      setMessages([]);
      return true;
    } catch (e) {
      onError?.(e instanceof Error ? e.message : '清空失败');
      return false;
    }
  }, [conv, streaming, onError]);

  /**
   * 上下文占用：按「仅最近 N 轮参与请求」的口径估算。
   * 这是启发式估算（与 DSH 的 context meter 同性质），不代表提供方的精确计数。
   */
  const usage = useMemo<ContextUsage>(() => {
    const contextWindow = activeModel?.context_window ?? 0;
    // 一轮 = user + assistant；未完成的流式消息也计入
    const windowSize = roundsLimit * 2;
    const truncatedByRounds = messages.length > windowSize;
    const scoped = truncatedByRounds ? messages.slice(-windowSize) : messages;
    let used = scoped.reduce((sum, m) => sum + messageTokens(m), 0);
    // 后端在历史前追加一条固定 system 提示词
    used += estimateTokens('You are a helpful assistant!');
    return {
      usedTokens: used,
      contextWindow,
      percent:
        contextWindow > 0
          ? Math.min(100, Math.round((used / contextWindow) * 100))
          : 0,
      messageCount: scoped.length,
      roundsLimit,
      truncatedByRounds,
    };
  }, [messages, activeModel?.context_window, roundsLimit]);

  return {
    // 会话
    convs,
    conv,
    setConv,
    createConv,
    removeConv,
    switchModel,
    clearHistory,
    renameConv,
    refreshConvs,
    // 消息
    messages,
    setMessages,
    input,
    setInput: updateInput,
    streaming,
    setStreaming,
    // 模型
    activeModel,
    draftModelId,
    setDraftModelId,
    // 用量
    usage,
    roundsLimit,
  };
}
