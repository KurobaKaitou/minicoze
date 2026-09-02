/**
 * 与后端对接的核心类型定义。
 * 字段命名与原版 coze-studio 的 IDL 风格保持一致（snake_case），
 * 后端 Go 结构体 json tag 按此对齐即可零改动对接。
 */

export interface User {
  user_id: number;
  name: string;
  unique_name: string;
  email: string;
  icon_url?: string;
  locale: string;
}

export interface Space {
  space_id: number;
  name: string;
  description: string;
  type: 'personal' | 'team';
  owner_user_id: number;
}

export type BotStatus = 'draft' | 'published';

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

/** 工作流试运行中单个节点的执行状态 */
export interface WorkflowRunNodeState {
  nodeId: string;
  title: string;
  type: string;
  status: 'running' | 'succeeded' | 'failed';
  outputs?: Record<string, unknown>;
}
