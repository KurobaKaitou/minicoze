/**
 * 与后端对接的核心类型定义。
 * 字段命名与原版 coze-studio 的 IDL 风格保持一致（snake_case），
 * 后端 Go 结构体 json tag 按此对齐即可零改动对接。
 */

/**
 * 用户(与后端 passport.User 对齐,2026-09 实测字段)。
 * user_id 为字符串雪花 ID;avatar_emoji 是前端本地扩展(后端无此字段,
 * 持久化在 localStorage,仅用于本地头像展示)。
 */
export interface User {
  user_id: string;
  name: string;
  unique_name: string;
  email: string;
  description?: string;
  avatar_url?: string;
  locale: string;
  /** 前端本地扩展:本地 emoji 头像,存 localStorage */
  avatar_emoji?: string;
}

export interface Space {
  space_id: number;
  name: string;
  description: string;
  type: 'personal' | 'team';
  owner_user_id: number;
}

export interface SpaceMember {
  user_id: number;
  name: string;
  role: 'owner' | 'admin' | 'member';
  joined_at: number;
}

export type BotStatus = 'draft' | 'published';

/** 智能体变量（P3 记忆体系，运行时可在 Prompt 中以 {{name}} 引用） */
export interface BotVariable {
  name: string;
  default_value: string;
  description: string;
}

/** 快捷指令：用户在聊天框输入 /name 触发 */
export interface ShortcutCommand {
  name: string;
  description: string;
  /** 触发后实际发送的内容 */
  content: string;
}

/** 智能体草稿配置（Agent IDE 里编辑的全部内容） */
export interface BotConfig {
  prompt: string; // 人设与回复逻辑
  model_id: string; // 关联 model_info.model_id
  temperature: number;
  top_p: number;
  context_rounds: number; // 携带的历史消息轮数
  max_tokens: number; // 最大回复长度
  plugin_ids: number[];
  workflow_ids: number[];
  knowledge_ids: number[];
  database_ids: number[];
  opening_statement: string; // 开场白
  suggested_questions: string[]; // 建议问题
  shortcut_commands: ShortcutCommand[]; // 快捷指令
  variables: BotVariable[]; // 自定义变量
  long_term_memory_enabled: boolean; // 长期记忆开关
  long_term_memory_window: number; // 记忆保留轮数
  fallback_answer: string; // 模型无答案时的兜底回复
  chat_background: string; // 调试聊天背景色（空 = 默认）
}

/** 智能体发布记录 */
export interface BotPublishRecord {
  record_id: number;
  bot_id: number;
  version: string;
  channels: string[];
  operator: string;
  published_at: number;
}

export interface Bot {
  bot_id: number;
  space_id: number;
  name: string;
  description: string;
  emoji: string; // P0 用 emoji 当头像，后端可存 icon_url 替代
  status: BotStatus;
  config: BotConfig;
  created_at: number;
  updated_at: number;
}

export type ModelProvider = 'openai' | 'volcengine' | 'ollama' | 'custom';

export interface ModelInfo {
  model_id: string;
  name: string; // 如 gpt-4o / doubao-pro-32k
  provider: ModelProvider;
  base_url: string;
  api_key_masked: string; // 脱敏后的 key，仅展示
  context_tokens: number;
  max_output_tokens: number;
  abilities: string[]; // function_call / multimodal / reasoning ...
  enabled: boolean;
  temperature: number;
  top_p: number;
}

/** 模型创建/编辑入参（api_key 仅写入，查询不回传） */
export interface ModelDraft {
  name: string;
  provider: ModelProvider;
  base_url: string;
  api_key?: string;
  context_tokens: number;
  max_output_tokens: number;
  temperature: number;
  top_p: number;
}

// ---------- 对话 ----------

export type ChatRole = 'user' | 'assistant';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  /** answer=正文；verbose=调用过程（插件/工作流执行卡片，P1 接入） */
  type: 'answer' | 'verbose';
  content: string;
  status: 'streaming' | 'completed' | 'failed';
  /** 思考过程文本（assistant 可选，reasoning 流式累加） */
  reasoning?: string;
}

/** 技能资源（插件/工作流/知识库/数据库）。P0 为静态 mock，后续替换为各域真实接口 */
export interface SkillResource {
  id: number;
  name: string;
  description: string;
  meta?: string;
}

export interface SkillResources {
  plugin: SkillResource[];
  workflow: SkillResource[];
  knowledge: SkillResource[];
  database: SkillResource[];
}

// ---------- 工作流 ----------

export type WorkflowStatus = 'draft' | 'published';

/** FlowGram 自由布局文档 JSON 中的节点 */
export interface WorkflowNodeJSON {
  id: string;
  type: string;
  position: { x: number; y: number };
  /** 表单值（title/model/prompt 等，由节点 formMeta 定义） */
  data: Record<string, unknown>;
}

/** FlowGram 文档 JSON：节点 + 连线 */
export interface WorkflowGraphJSON {
  nodes: WorkflowNodeJSON[];
  edges: { sourceNodeID: string; targetNodeID: string }[];
}

export interface Workflow {
  workflow_id: number;
  space_id: number;
  name: string;
  description: string;
  status: WorkflowStatus;
  /** 画布文档（FlowGram JSON） */
  graph: WorkflowGraphJSON;
  created_at: number;
  updated_at: number;
}

/** 工作流发布记录 */
export interface WorkflowPublishRecord {
  record_id: number;
  workflow_id: number;
  version: string;
  operator: string;
  remark: string;
  published_at: number;
}

/** 工作流试运行中单个节点的执行状态 */
export interface WorkflowRunNodeState {
  nodeId: string;
  title: string;
  type: string;
  status: 'running' | 'succeeded' | 'failed';
  outputs?: Record<string, unknown>;
  durationMs?: number;
  error?: string;
}

// ---------- 知识库 ----------

export type KnowledgeType = 'text' | 'table';
export type DocStatus = 'queued' | 'indexing' | 'completed' | 'failed';

/** 分段策略：自定义分隔符 / 最大分段长度 / 重叠 */
export interface SegmentConfig {
  delimiter: string;
  max_length: number;
  overlap: number;
}

export interface Knowledge {
  knowledge_id: number;
  space_id: number;
  name: string;
  description: string;
  type: KnowledgeType;
  segment_config: SegmentConfig;
  doc_count: number;
  chunk_count: number;
  created_at: number;
  updated_at: number;
}

export interface KnowledgeDoc {
  doc_id: number;
  knowledge_id: number;
  name: string;
  chunk_count: number;
  status: DocStatus;
  size: string;
  created_at: number;
}

export interface KnowledgeChunk {
  chunk_id: number;
  doc_id: number;
  content: string;
  enabled: boolean;
}

export interface SearchHit {
  chunk_id: number;
  doc_name: string;
  content: string;
  score: number;
}

// ---------- 插件 ----------

export type PluginSource = 'openapi' | 'curl' | 'manual';

export interface PluginTool {
  tool_id: number;
  plugin_id: number;
  name: string;
  description: string;
  /** 参数摘要，如 city:string, date?:string */
  params: string;
}

/** 插件鉴权配置 */
export interface PluginAuth {
  type: 'none' | 'api_key';
  /** 脱敏展示用 */
  key_masked?: string;
}

export interface Plugin {
  plugin_id: number;
  space_id: number;
  name: string;
  description: string;
  source: PluginSource;
  tools: PluginTool[];
  auth: PluginAuth;
  /** 官方商店插件标记 */
  is_official?: boolean;
  created_at: number;
  updated_at: number;
}

// ---------- 数据库 ----------

export type FieldType = 'string' | 'integer' | 'number' | 'boolean' | 'time';

export interface DatabaseField {
  name: string;
  type: FieldType;
  description: string;
  required: boolean;
}

export interface DatabaseTable {
  database_id: number;
  space_id: number;
  name: string;
  description: string;
  fields: DatabaseField[];
  rows: Record<string, unknown>[];
  created_at: number;
  updated_at: number;
}

// ---------- 提示词 ----------

export interface Prompt {
  prompt_id: number;
  space_id: number;
  name: string;
  description: string;
  content: string;
  created_at: number;
  updated_at: number;
}

// ---------- 应用 ----------

export interface App {
  app_id: number;
  space_id: number;
  name: string;
  description: string;
  workflow_ids: number[];
  status: 'draft' | 'published';
  created_at: number;
  updated_at: number;
}

// ---------- 个人访问令牌（PAT） ----------

export interface PatToken {
  token_id: number;
  name: string;
  /** 列表中脱敏；创建响应里返回一次完整值 */
  token: string;
  created_at: number;
  last_used_at: number | null;
}

// ---------- 模板商店 ----------

export interface BotTemplate {
  template_id: number;
  name: string;
  description: string;
  emoji: string;
  category: string;
  /** 模板预设的智能体配置 */
  config: Partial<BotConfig>;
}
