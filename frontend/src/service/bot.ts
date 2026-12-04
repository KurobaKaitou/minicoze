import { get, post } from './http';
import type {
  AgentDraftInfo,
  AgentPublishInfo,
  AgentVersionInfo,
  Bot,
  BotConfig,
  PublishConnector,
  ShortcutCommand,
} from './types';

/** 后端的 shortcut_command jsonb（字符串）→ 前端快捷指令数组；坏数据一律降级成空数组 */
function parseShortcutCommands(raw: string | undefined): ShortcutCommand[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is Record<string, unknown> => !!v && typeof v === 'object')
      .map((v) => ({
        name: String(v.name ?? ''),
        description: String(v.description ?? ''),
        content: String(v.content ?? ''),
      }));
  } catch {
    return [];
  }
}

/**
 * 智能体（agent 域，阶段四）接口层 + 双向字段映射。
 *
 * 草稿 CRUD 的字段是分组 jsonb：
 * model_info / onboarding_info 是复合结构，plugin.go / knowledge / workflow /
 * database_config 是后端不解析的 JSON 字符串。上层组件继续用扁平的 BotConfig，
 * 分组与拆包全部收在这里。
 *
 * 另有 5 个 BotConfig 字段后端没有对应列（本地扩展），存 localStorage，
 * 不参与请求：variables / long_term_memory_enabled /
 * long_term_memory_window / fallback_answer / chat_background。
 *
 * 发布/版本流（阶段四收尾）：publish 把当前草稿冻结成 version 快照并记录一次发布，
 * publishHistory 查历史。版本号由后端生成（v1/v2/...），前端不参与。
 */

/** 本地扩展字段的 localStorage key 前缀 */
const LOCAL_KEY_PREFIX = 'mc:bot-local:';

/** 后端无对应列、仅存本地的字段（localStorage 持久化，不参与请求） */
type LocalConfigKey =
  | 'variables'
  | 'long_term_memory_enabled'
  | 'long_term_memory_window'
  | 'fallback_answer'
  | 'chat_background';

/** 本地扩展字段子集 */
type LocalConfig = Pick<BotConfig, LocalConfigKey>;

/** 打包进 model_info 的字段 */
const MODEL_CONFIG_KEYS = [
  'model_id',
  'temperature',
  'top_p',
  'context_rounds',
  'max_tokens',
] as const;

/** 智能体配置默认值（后端缺省字段 + 本地扩展字段的兜底） */
export function defaultBotConfig(): BotConfig {
  return {
    prompt: '',
    model_id: '',
    temperature: 0.7,
    top_p: 0.9,
    context_rounds: 10,
    max_tokens: 2048,
    plugin_ids: [],
    workflow_ids: [],
    knowledge_ids: [],
    database_ids: [],
    opening_statement: '',
    suggested_questions: [],
    shortcut_commands: [],
    variables: [],
    long_term_memory_enabled: false,
    long_term_memory_window: 10,
    fallback_answer: '',
    chat_background: '',
  };
}

/**
 * 最近一次拿到的完整配置（按 agent_id 缓存）。
 * model_info / onboarding_info 是整体替换的 jsonb，只传部分子键会把其余子键
 * 清空，所以增量更新时先用这里补齐；每次 detail/list/create/update 都会刷新。
 */
const lastKnownConfigs = new Map<string, BotConfig>();

/** 去掉值为 undefined 的键，避免局部 patch 覆盖掉缓存里的完整值 */
function pickDefined<T extends object>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k as keyof T] = v as T[keyof T];
  }
  return out;
}

function pickLocal(config: BotConfig): LocalConfig {
  return {
    variables: config.variables,
    long_term_memory_enabled: config.long_term_memory_enabled,
    long_term_memory_window: config.long_term_memory_window,
    fallback_answer: config.fallback_answer,
    chat_background: config.chat_background,
  };
}

/** 读本地扩展字段；无记录、非法 JSON 或字段类型不符时逐项回退默认值 */
function readLocalConfig(agentId: string): LocalConfig {
  const base = pickLocal(defaultBotConfig());
  try {
    const raw = localStorage.getItem(LOCAL_KEY_PREFIX + agentId);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      variables: Array.isArray(parsed.variables)
        ? (parsed.variables as LocalConfig['variables'])
        : base.variables,
      long_term_memory_enabled:
        typeof parsed.long_term_memory_enabled === 'boolean'
          ? parsed.long_term_memory_enabled
          : base.long_term_memory_enabled,
      long_term_memory_window:
        typeof parsed.long_term_memory_window === 'number'
          ? parsed.long_term_memory_window
          : base.long_term_memory_window,
      fallback_answer:
        typeof parsed.fallback_answer === 'string'
          ? parsed.fallback_answer
          : base.fallback_answer,
      chat_background:
        typeof parsed.chat_background === 'string'
          ? parsed.chat_background
          : base.chat_background,
    };
  } catch {
    return base;
  }
}

/** 写本地扩展字段：只落 patch 里实际出现的键，其余保持原值 */
function writeLocalConfig(agentId: string, patch: Partial<BotConfig>): void {
  const next = readLocalConfig(agentId);
  if (patch.variables !== undefined) next.variables = patch.variables;
  if (patch.long_term_memory_enabled !== undefined)
    next.long_term_memory_enabled = patch.long_term_memory_enabled;
  if (patch.long_term_memory_window !== undefined)
    next.long_term_memory_window = patch.long_term_memory_window;
  if (patch.fallback_answer !== undefined)
    next.fallback_answer = patch.fallback_answer;
  if (patch.chat_background !== undefined)
    next.chat_background = patch.chat_background;
  try {
    localStorage.setItem(LOCAL_KEY_PREFIX + agentId, JSON.stringify(next));
  } catch {
    // 隐私模式 / 配额超限：本地字段退化为会话内存态，不影响接口调用
  }
}

/**
 * 解析后端透传的 JSON 字符串字段（plugin.go / workflow / knowledge /
 * database_config）。后端不校验内部结构，历史默认值也不统一
 * （plugin.go/workflow/database_config 是 "[]"，knowledge 是 "{}"），
 * 所以「非法 JSON」「不是数组」一律兜底成空数组。
 */
/** 工作流 id 列表（M1a 起字符串化，不做 Number 转换保精度） */
function parseStrIdList(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((v) => String(v)).filter((s) => s.length > 0);
  } catch {
    return [];
  }
}

function parseIdList(raw: string | undefined): number[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((v) => Number(v)).filter((n) => Number.isFinite(n));
  } catch {
    return [];
  }
}

/** 后端 AgentDraftInfo → 上层扁平 Bot */
function draftToBot(d: AgentDraftInfo): Bot {
  const local = readLocalConfig(d.agent_id);
  const config: BotConfig = {
    prompt: d.prompt ?? '',
    model_id: d.model_info?.model_id ?? '',
    temperature: d.model_info?.temperature ?? 0.7,
    top_p: d.model_info?.top_p ?? 0.9,
    context_rounds: d.model_info?.context_rounds ?? 10,
    max_tokens: d.model_info?.max_tokens ?? 2048,
    plugin_ids: parseIdList(d.plugin),
    workflow_ids: parseStrIdList(d.workflow),
    knowledge_ids: parseIdList(d.knowledge),
    database_ids: parseIdList(d.database_config),
    opening_statement: d.onboarding_info?.opening_statement ?? '',
    suggested_questions: d.onboarding_info?.suggested_questions ?? [],
    shortcut_commands: parseShortcutCommands(d.shortcut_command),
    ...local,
  };
  lastKnownConfigs.set(d.agent_id, config);

  return {
    agent_id: d.agent_id,
    space_id: d.space_id,
    name: d.name ?? '',
    description: d.description ?? '',
    emoji: d.icon_uri ?? '',
    config,
    created_at: d.created_at,
    updated_at: d.updated_at,
  };
}

/** 增量更新入参：字段未传即不更新（后端按 optional 判断） */
export interface BotUpdatePayload {
  agent_id: string;
  name?: string;
  description?: string;
  icon_uri?: string;
  config?: Partial<BotConfig>;
}

/**
 * 把扁平 patch 拆成后端请求体。
 * 关键点：只有 patch 里「实际出现的键」才放进请求体 —— 后端是增量更新，
 * 传空值会覆盖原值；本地扩展字段写 localStorage，不发请求。
 */
function buildUpdateBody(payload: BotUpdatePayload): Record<string, unknown> {
  const { agent_id, config } = payload;
  const body: Record<string, unknown> = { agent_id };
  if (payload.name !== undefined) body.name = payload.name;
  if (payload.description !== undefined) body.description = payload.description;
  if (payload.icon_uri !== undefined) body.icon_uri = payload.icon_uri;
  if (!config) return body;

  writeLocalConfig(agent_id, config);

  if (config.prompt !== undefined) body.prompt = config.prompt;

  if (MODEL_CONFIG_KEYS.some((k) => config[k] !== undefined)) {
    // model_info 整体替换：用最近一次完整配置补齐未改动的子键
    const base = lastKnownConfigs.get(agent_id) ?? defaultBotConfig();
    const merged = { ...base, ...pickDefined(config) };
    body.model_info = {
      model_id: merged.model_id,
      temperature: merged.temperature,
      top_p: merged.top_p,
      max_tokens: merged.max_tokens,
      context_rounds: merged.context_rounds,
    };
  }

  if (
    config.opening_statement !== undefined ||
    config.suggested_questions !== undefined
  ) {
    // onboarding_info 同样是整体替换，缺的键用缓存/默认值补齐
    const base = lastKnownConfigs.get(agent_id) ?? defaultBotConfig();
    const merged = { ...base, ...pickDefined(config) };
    body.onboarding_info = {
      opening_statement: merged.opening_statement,
      suggested_questions: merged.suggested_questions,
    };
  }

  if (config.plugin_ids !== undefined)
    body.plugin = JSON.stringify(config.plugin_ids);
  if (config.workflow_ids !== undefined)
    body.workflow = JSON.stringify(config.workflow_ids);
  if (config.knowledge_ids !== undefined)
    body.knowledge = JSON.stringify(config.knowledge_ids);
  if (config.database_ids !== undefined)
    body.database_config = JSON.stringify(config.database_ids);

  // 快捷指令从阶段 6.5 起走后端 jsonb 列（不再存 localStorage）
  if (config.shortcut_commands !== undefined)
    body.shortcut_command = JSON.stringify(config.shortcut_commands);

  return body;
}

export const botApi = {
  /** 空间下的智能体列表 */
  list: async (spaceId: string) => {
    const drafts = await get<AgentDraftInfo[]>(
      `/agent/list?space_id=${encodeURIComponent(spaceId)}`,
    );
    return drafts.map(draftToBot);
  },

  /** 单个智能体详情 */
  detail: async (agentId: string) => {
    const draft = await get<AgentDraftInfo>(
      `/agent/detail?agent_id=${encodeURIComponent(agentId)}`,
    );
    return draftToBot(draft);
  },

  /** 创建草稿（icon_uri / model_info / prompt 走后续 update 增量补齐） */
  create: async (payload: {
    space_id: string;
    name: string;
    description?: string;
  }) => {
    const draft = await post<AgentDraftInfo>('/agent/create', payload);
    return draftToBot(draft);
  },

  /** 增量更新：只提交实际传了的字段 */
  update: async (payload: BotUpdatePayload) => {
    const draft = await post<AgentDraftInfo>(
      '/agent/update',
      buildUpdateBody(payload),
    );
    return draftToBot(draft);
  },

  /** 删除草稿（后端软删） */
  remove: (agentId: string) =>
    post<null>('/agent/delete', { agent_id: agentId }),

  /**
   * 发布：把当前草稿冻结成一个版本快照，并记录一次发布。
   * connectors 不传时后端按 IDL 约定兜底成 ['api']；版本号由后端生成（v1/v2/...）。
   */
  publish: (payload: {
    agent_id: string;
    connectors?: PublishConnector[];
    version_desc?: string;
  }) => post<AgentVersionInfo>('/agent/publish', payload),

  /** 发布历史（按发布时间倒序） */
  publishHistory: (agentId: string) =>
    get<AgentPublishInfo[]>(
      `/agent/publish_history?agent_id=${encodeURIComponent(agentId)}`,
    ),
};
