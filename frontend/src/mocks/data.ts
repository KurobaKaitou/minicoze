import type {
  App,
  BotConfig,
  BotTemplate,
  DatabaseTable,
  ModelInfo,
  ModelProviderInfo,
  PatToken,
  Plugin,
  Prompt,
  Space,
  User,
} from '@/service/types';
import type { WorkflowMeta } from '@/service/workflow';

/*
 * mock 专用类型：真实 Bot 已切到后端 agent 域（agent_id 字符串 / 仅草稿态），
 * 这里保留旧的 bot_id 数字形态，让 mock 这份「假后端」自洽，MSW 已关闭不生效。
 */

/** mock 智能体（旧形态，仅 mock 内部使用） */
export interface MockBot {
  bot_id: number;
  space_id: number;
  name: string;
  description: string;
  emoji: string;
  status: 'draft' | 'published';
  config: BotConfig;
  created_at: number;
  updated_at: number;
}

/** mock 智能体发布记录（仅 mock 内部使用） */
export interface MockBotPublishRecord {
  record_id: number;
  bot_id: number;
  version: string;
  channels: string[];
  operator: string;
  published_at: number;
}

/**
 * mock 数据库（内存态）：刷新页面即重置。
 * 后端就绪后整个 mocks/ 目录删掉即可，业务代码不感知。
 */

export interface MockUser extends User {
  password: string;
}

export const SESSION_COOKIE = 'minicoze_session';

/**
 * sessionKey -> userId。
 * handlers 跑在页面上下文里，内存 Map 会在整页刷新后清空，
 * 导致「已登录但刷新即 401」，所以持久化到 localStorage（模拟服务端会话）。
 */
const SESSION_LS_KEY = 'minicoze_mock_sessions';

function loadSessions(): Map<string, number> {
  try {
    const raw = localStorage.getItem(SESSION_LS_KEY);
    if (!raw) return new Map();
    return new Map(
      Object.entries(JSON.parse(raw) as Record<string, number>).map(
        ([k, v]) => [k, Number(v)],
      ),
    );
  } catch {
    return new Map();
  }
}

export const sessionStore = loadSessions();

export function persistSessions() {
  localStorage.setItem(
    SESSION_LS_KEY,
    JSON.stringify(Object.fromEntries(sessionStore)),
  );
}

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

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

export const db = {
  users: [] as MockUser[],
  spaces: [] as Space[],
  bots: [] as MockBot[],
  modelProviders: [] as ModelProviderInfo[],
  models: [] as ModelInfo[],
  workflows: [] as WorkflowMeta[],
  plugins: [] as Plugin[],
  databases: [] as DatabaseTable[],
  prompts: [] as Prompt[],
  apps: [] as App[],
  patTokens: [] as PatToken[],
  templates: [] as BotTemplate[],
  botPublishes: [] as MockBotPublishRecord[],
};

// ---------- 种子数据 ----------

db.users.push({
  // 与后端 passport.User 契约一致：json tag 是 id（不是 user_id）
  id: '7682372215437787136',
  name: '小雨',
  unique_name: 'xiaoyu',
  email: 'test@minicoze.dev',
  description: '',
  avatar_url: '',
  locale: 'zh-CN',
  password: '123456',
});

db.spaces.push({
  space_id: 1,
  name: '个人空间',
  description: '默认个人空间',
  space_type: 'personal',
  owner_user_id: 1,
});

db.modelProviders.push(
  {
    provider_id: '1',
    name: 'DeepSeek 官方',
    protocol: 'openai',
    api_protocol: 'openai-completions',
    base_url: 'https://api.deepseek.com/v1',
    api_key_masked: 'sk-****demo',
    status: 1,
    created_at: now - 3 * DAY,
    updated_at: now - 1 * DAY,
  },
  {
    provider_id: '2',
    name: '本地 Ollama',
    protocol: 'ollama',
    api_protocol: 'openai-completions',
    base_url: 'http://127.0.0.1:11434',
    api_key_masked: '',
    status: 1,
    created_at: now - 2 * DAY,
    updated_at: now - 2 * DAY,
  },
);

/** 同步/手动模型的通用参数元数据（聊天模型三件套） */
const chatParamMeta: ModelInfo['parameters'] = [
  {
    name: 'temperature',
    label: '温度',
    type: 'float',
    min: 0,
    max: 2,
    default: 0.7,
  },
  {
    name: 'top_p',
    label: 'Top P',
    type: 'float',
    min: 0,
    max: 1,
    default: 0.9,
  },
  {
    name: 'max_tokens',
    label: '最大回复长度',
    type: 'int',
    min: 1,
    max: 8192,
    default: 2048,
  },
];

db.models.push(
  {
    model_id: 'deepseek-chat',
    provider_id: '1',
    provider_name: 'DeepSeek 官方',
    name: 'deepseek-chat',
    display_name: 'DeepSeek Chat',
    type: 0,
    context_window: 65536,
    max_output_tokens: 8192,
    capability: { function_call: true, json_output: true },
    parameters: chatParamMeta,
    source: 1,
    status: 1,
    created_at: now - 3 * DAY,
    updated_at: now - 1 * DAY,
  },
  {
    model_id: 'deepseek-reasoner',
    provider_id: '1',
    provider_name: 'DeepSeek 官方',
    name: 'deepseek-reasoner',
    display_name: 'DeepSeek Reasoner',
    type: 0,
    // 同步接口拿不到的事实属性，0 = 未知（演示 0 约定）
    context_window: 0,
    max_output_tokens: 0,
    capability: {},
    parameters: chatParamMeta,
    source: 1,
    status: 1,
    created_at: now - 3 * DAY,
    updated_at: now - 1 * DAY,
  },
  {
    model_id: 'qwen2.5:7b',
    provider_id: '2',
    provider_name: '本地 Ollama',
    name: 'qwen2.5:7b',
    display_name: 'Qwen2.5 7B',
    type: 0,
    context_window: 32768,
    max_output_tokens: 4096,
    capability: {},
    parameters: chatParamMeta,
    source: 1,
    status: 2,
    created_at: now - 2 * DAY,
    updated_at: now - 2 * DAY,
  },
);

const weatherConfig: BotConfig = {
  ...defaultBotConfig(),
  prompt:
    '你是天气小助手，负责回答用户关于天气的问题。回答要简洁明了，并给出穿衣/出行建议。',
  model_id: 'deepseek-chat',
  temperature: 0.5,
  plugin_ids: [2],
  opening_statement: '你好！我是天气小助手 🌤️ 告诉我你想查询哪个城市的天气吧~',
  suggested_questions: ['北京今天天气怎么样？', '上海周末适合出游吗？'],
};

const weeklyReportConfig: BotConfig = {
  ...defaultBotConfig(),
  prompt:
    '你是周报生成器。用户会给你本周的工作片段，你需要整理成结构清晰的周报，包含「本周完成」「下周计划」「风险与求助」三部分。',
  model_id: 'deepseek-reasoner',
  plugin_ids: [1],
  workflow_ids: ['1'],
  opening_statement: '把本周做的事情丢给我，我来帮你生成周报 📝',
  suggested_questions: ['帮我把这些工作记录整理成周报'],
};

const oralCoachConfig: BotConfig = {
  ...defaultBotConfig(),
  prompt:
    '你是英语口语教练，与用户进行英语对话练习。用户说中文时提醒他用英语，回答后给出地道的表达建议。',
  model_id: 'deepseek-chat',
  opening_statement: "Hi! I'm your oral English coach 🎯 Let's practice!",
  suggested_questions: ['I want to practice a job interview.'],
};

const docQaConfig: BotConfig = {
  ...defaultBotConfig(),
  prompt:
    '你是产品手册问答助手，只根据知识库内容回答问题；回答末尾注明引用来源。知识库没有的内容要如实告知。',
  model_id: 'deepseek-chat',
  temperature: 0.3,
  knowledge_ids: [1],
  opening_statement: '我是产品手册问答助手 📚 基于知识库回答你的问题。',
  suggested_questions: ['如何创建一个智能体？'],
};

db.bots.push(
  {
    bot_id: 1,
    space_id: 1,
    name: '天气小助手',
    description: '查询全球城市天气，支持穿衣与出行建议',
    emoji: '🌤️',
    status: 'published',
    config: weatherConfig,
    created_at: now - 7 * DAY,
    updated_at: now - 2 * 60 * 60 * 1000,
  },
  {
    bot_id: 2,
    space_id: 1,
    name: '周报生成器',
    description: '把零散的工作记录整理成结构化周报',
    emoji: '📝',
    status: 'draft',
    config: weeklyReportConfig,
    created_at: now - 5 * DAY,
    updated_at: now - 1 * DAY,
  },
  {
    bot_id: 3,
    space_id: 1,
    name: '英语口语教练',
    description: '陪你练英语对话，纠正表达并给出地道说法',
    emoji: '🎯',
    status: 'draft',
    config: oralCoachConfig,
    created_at: now - 3 * DAY,
    updated_at: now - 2 * DAY,
  },
  {
    bot_id: 4,
    space_id: 1,
    name: '产品手册问答',
    description: '基于产品知识库的智能问答',
    emoji: '📚',
    status: 'published',
    config: docQaConfig,
    created_at: now - 2 * DAY,
    updated_at: now - 5 * 60 * 60 * 1000,
  },
);

/** 技能资源（P0 静态 mock，P1/P2 由各域接口提供） */
export const skillResourceSeed = {
  plugin: [
    { id: 1, name: '必应搜索', description: '联网搜索实时信息', meta: '官方' },
    {
      id: 2,
      name: '墨迹天气',
      description: '查询城市实时与预报天气',
      meta: '官方',
    },
    { id: 3, name: '图片生成', description: '根据描述生成图片', meta: '官方' },
    { id: 4, name: '链接读取', description: '读取网页链接内容', meta: '官方' },
  ],
  workflow: [
    { id: 1, name: '周报生成工作流', description: '输入工作记录 → 结构化周报' },
    { id: 2, name: '天气查询工作流', description: '城市 → 天气查询 → 建议' },
  ],
  knowledge: [
    {
      id: 1,
      name: '产品手册',
      description: 'MiniCoze 产品使用手册',
      meta: '3 个文档',
    },
    {
      id: 2,
      name: '常见问题库',
      description: '客服 FAQ 语料',
      meta: '12 个文档',
    },
  ],
  database: [
    { id: 1, name: '客户信息表', description: '客户基础信息，支持智能体查询' },
    { id: 2, name: '订单记录表', description: '订单流水数据' },
  ],
};
