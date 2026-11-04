/**
 * 与后端对接的核心类型定义。
 * 字段命名与原版 coze-studio 的 IDL 风格保持一致（snake_case），
 * 后端 Go 结构体 json tag 按此对齐即可零改动对接。
 */

// ---------- 设计系统 ----------

/**
 * 状态标签语义色（StatusTag 组件与 service 层状态映射共用）。
 * 语义 5 种（success/warning/error/info/neutral）+ 类别 4 种
 * （green/blue/teal/purple，分类标签的彩色点缀）；具体色值见 styles/global.css
 * 的 --mc-* token。选色纪律：一行里彩色标签 ≤ 2 个，超出的用 neutral。
 */
export type StatusTone =
  | 'success'
  | 'warning'
  | 'error'
  | 'info'
  | 'neutral'
  | 'green'
  | 'blue'
  | 'teal'
  | 'purple';

/**
 * 用户(与后端 passport.User 对齐,2026-09 实测字段)。
 * id 为字符串雪花 ID（后端 json tag 是 `id,string`，不是 user_id）；avatar_emoji 是前端本地扩展（后端无此字段，
 * 持久化在 localStorage,仅用于本地头像展示)。
 */
export interface User {
  id: string;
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
  space_type: 'personal' | 'team';
  owner_user_id: number;
}

export interface SpaceMember {
  user_id: number;
  name: string;
  role: 'owner' | 'admin' | 'member';
  joined_at: number;
}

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

// ---------- 智能体（agent 域，阶段四） ----------

/*
 * BotConfig 保留全部字段（组件依赖它）。其中 6 个字段后端尚无对应列
 * （variables / shortcut_commands / long_term_memory_enabled /
 * long_term_memory_window / fallback_answer / chat_background），
 * 由 service/bot.ts 存 localStorage，不参与后端请求。
 */

/**
 * 后端 AgentDraftInfo 的前端镜像（字段名与后端 json 一一对应）。
 * 约定：i64 在 JSON 边界统一字符串化；plugin.go / knowledge / workflow /
 * database_config 是 jsonb 原样透传的 JSON 字符串，后端不解析其内部结构。
 */
export interface AgentDraftInfo {
  agent_id: string;
  space_id: string;
  name: string;
  description: string;
  /** 当前用 emoji 承载，后续可换对象存储 URL */
  icon_uri: string;
  model_info: {
    model_id?: string;
    temperature?: number;
    top_p?: number;
    max_tokens?: number;
    context_rounds?: number;
  };
  prompt: string;
  onboarding_info: {
    opening_statement?: string;
    suggested_questions?: string[];
  };
  plugin: string;
  knowledge: string;
  workflow: string;
  database_config: string;
  /** 快捷指令 jsonb 原样透传（阶段 6.5：从 localStorage 迁到后端草稿） */
  shortcut_command: string;
  bot_mode: number;
  created_at: number;
  updated_at: number;
}

/** 发布渠道（与后端 entity.PublishedConnector 对齐；阶段 9 引入 connector 表后可能扩展） */
export type PublishConnector = 'api' | 'chat_sdk' | 'web';

/** 一次发布生成的版本信息（后端 AgentVersionInfo） */
export interface AgentVersionInfo {
  agent_id: string;
  version: string;
  /** unix milliseconds */
  created_at: number;
}

/** 发布历史条目（后端 AgentPublishInfo，按发布时间倒序） */
export interface AgentPublishInfo {
  version: string;
  connectors: string[];
  version_desc?: string;
  /** unix milliseconds */
  published_at: number;
}

/**
 * 上层组件使用的扁平智能体视图。
 * 草稿字段到 AgentDraftInfo 的双向映射统一收在 service/bot.ts：
 * 组件不需要知道 jsonb 分组与本地扩展字段的细节。
 *
 * 发布状态不在草稿里（后端 draft 表没有该列），由页面按需单独查
 * botApi.publishHistory 推断，避免每次列表都多打一轮请求。
 */
export interface Bot {
  agent_id: string;
  space_id: string;
  name: string;
  description: string;
  /** 由后端 icon_uri 映射（当前存 emoji） */
  emoji: string;
  config: BotConfig;
  created_at: number;
  updated_at: number;
}

// ---------- 模型服务 ----------

/** 供应商协议族（M1 支持 openai 兼容与 ollama；gemini 等后续扩展） */
export type ProviderProtocol = 'openai' | 'ollama';

/** openai 族内的 API 面 */
export type ApiProtocol = 'openai-completions' | 'openai-responses';

/** 模型类型：0-LLM 1-Embedding 2-Rerank（对齐后端 model.type） */
export type ModelType = 0 | 1 | 2;

/** 模型来源：1-供应商同步 2-手动录入 */
export type ModelSource = 1 | 2;

/** 启用状态：1-启用 2-停用（与 backend/domain/modelmgr/entity/model.go 的 ModelStatusEnabled/Disabled 对齐） */
export type ModelStatus = 1 | 2;

export interface ModelProviderInfo {
  provider_id: string; // 后端 int64 ID，API 边界统一字符串化（同 user_id 约定）
  name: string;
  protocol: ProviderProtocol;
  api_protocol: ApiProtocol;
  base_url: string;
  api_key_masked: string; // 脱敏仅展示；写入走 create/update 的 api_key
  status: ModelStatus;
  created_at: number;
  updated_at: number;
}

/** 供应商创建/编辑入参（api_key 仅写入不回传；编辑留空 = 不修改） */
export interface ModelProviderDraft {
  name: string;
  protocol: ProviderProtocol;
  api_protocol: ApiProtocol;
  base_url: string;
  api_key?: string;
}

/** 模型能力开关（jsonb；同步接口拿不到，默认全关手动维护） */
export interface ModelCapability {
  function_call?: boolean;
  json_output?: boolean;
  multi_modal?: boolean;
  image_understanding?: boolean;
}

/** 模型参数元数据（非参数值）：渲染参数表单 + 运行时默认值兜底 */
export interface ModelParamMeta {
  name: string; // temperature / max_tokens / top_p
  label?: string;
  type: 'float' | 'int' | 'bool';
  min?: number;
  max?: number;
  default?: number;
}

/**
 * 模型定价（USD / 1M tokens），阶段 7 起结构化下发。
 * 「未定价」= 字段全缺省（对应旧 jsonb 语义的 {}）。
 */
export interface ModelPricing {
  input?: number;
  output?: number;
  cache_read?: number;
}

export interface ModelInfo {
  model_id: string;
  provider_id: string;
  /** 列表接口 join 回的供应商显示名 */
  provider_name?: string;
  /** API 调用名，如 deepseek-chat；provider 内唯一（同步 upsert 去重键，不可改） */
  name: string;
  display_name: string;
  type: ModelType;
  /** 上下文上限（tokens），0 = 未知（模型事实属性，非可调参数） */
  context_window: number;
  /** 单次输出上限（tokens），0 = 未知；区别于 parameters 里的 max_tokens 旋钮 */
  max_output_tokens: number;
  capability: ModelCapability;
  parameters: ModelParamMeta[];
  source: ModelSource;
  status: ModelStatus;
  created_at: number;
  /** 每 1M token 单价（USD），阶段 7 起结构化对象下发；字段缺省 = 未配置该项 */
  pricing?: ModelPricing;
  updated_at: number;
}

/** 手动添加模型入参（编辑时 name 不可改：同步去重键） */
export interface ModelDraft {
  provider_id: string;
  name: string;
  display_name?: string;
  type?: ModelType;
  context_window?: number;
  max_output_tokens?: number;
  capability?: ModelCapability;
}

/** 供应商同步模型结果 */
export interface ModelSyncResult {
  added: number;
  updated: number;
}

// ---------- 对话 ----------

export type ChatRole = 'user' | 'assistant';

/** 工具消息 Ext 字段的形状（后端 jsonb 原样透传） */
export interface ToolCallExt {
  call_id?: string;
  /** 工具真名（模型可能编一个不存在的名字，此时缺省） */
  tool_name?: string;
  /** 所属插件名 */
  plugin?: string;
  /** HTTP 状态码；网络层失败为 0 */
  status?: number;
  cost_ms?: number;
  /** success / fail —— 后端按「有没有报错」判定，比 HTTP status 更语义化 */
  plugin_status?: string;
}

/**
 * 「工具调用」卡片的数据。
 *
 * 一次调用在后端是两条消息（function_call + tool_response），
 * 流式过程中是两个 SSE 事件（conversation.tool.call / tool.result）。
 * 前端合成成这一个对象：卡片一出现是「运行中」，result 到了就地变成成功/失败，
 * 不追加第二张卡 —— 用户眼里这是「一次调用」，不是两条记录。
 */
export interface ChatToolCall {
  /** 模型给的调用 id：call 与 result 靠它配对，也做列表 key */
  callId: string;
  /** 模型请求的函数名（toolcall 的索引键，可能不等于工具真名） */
  callName: string;
  /** 工具真名；后端反查得到时才有 */
  toolName?: string;
  /** 所属插件名 */
  pluginName?: string;
  /** 模型给的参数原文（保留原字符串不解析：可能是坏 JSON，界面上要能看见坏的样子） */
  arguments: string;
  /** running = 已发起未返回 */
  status: 'running' | 'success' | 'fail';
  /** HTTP 状态码（result 到达后才有） */
  httpStatus?: number;
  /** 后端计时的耗时（ms） */
  costMs?: number;
  /** 工具返回原文（可能不是 JSON） */
  result?: string;
  /** 失败原因（网络层失败 / 工具不存在） */
  error?: string;
}

/**
 * 召回卡片里的一条命中。
 *
 * 后端 Citation 结构体没有 json tag，序列化出来就是 Go 字段名（首字母大写）——
 * 这里照抄，别改成驼峰，否则字段全变 undefined。
 */
export interface KnowledgeCitation {
  /** 编号：答案正文里的 [n] 指的就是它 */
  Index: number;
  SliceID: number;
  DocumentID: number;
  KnowledgeID?: number;
  /** 文档名（召回上下文里的标题） */
  DocumentName: string;
  /** RRF 融合分：只在同一轮内可比 */
  Score: number;
  /** 切片正文（卡片里预览，点开看全文） */
  Content: string;
}

/**
 * 知识库召回结果（一轮对话一条）。
 *
 * 两个来源的形状略有差别，统一到这一个结构，归一化在 chat.ts 的 toKnowledgeRecall：
 *   - 流式：conversation.knowledge.recall 事件（字段叫 status，且不带 degraded）
 *   - 历史：message_type='knowledge' 的 content（JSON，字段叫 status_code）
 */
export interface KnowledgeRecall {
  /** 检索用的查询词（= 用户这一轮的问题） */
  query?: string;
  /** 0 = 正常；非 0 = 检索失败，本轮已降级成普通回答（回答里不会有引用） */
  status_code: number;
  citations: KnowledgeCitation[];
  /** 各路耗时（ms）：embed / dense / sparse / bm25 / rrf */
  timings_ms?: Record<string, number>;
  /** 多路重叠度（只对单库有意义） */
  overlap?: Record<string, number>;
  /** 检索失败被跳过的知识库 id */
  degraded?: number[];
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  /**
   * answer  = 模型说的话（正文）
   * verbose = 调用过程卡片（工具调用 / 工作流节点）：不是模型说的话，
   *           所以渲染成独立卡片，不套气泡
   */
  type: 'answer' | 'verbose';
  content: string;
  status: 'streaming' | 'completed' | 'failed';
  /** 失败原因（后端 conversation.chat.failed 的 msg；空则 UI 用默认文案） */
  error?: string;
  /** 思考过程文本（assistant 可选，reasoning 流式累加） */
  reasoning?: string;
  /** type='verbose' 时的工具调用载荷 */
  tool?: ChatToolCall;
  /** type='verbose' 时的知识库召回载荷（和工具卡同一族的过程卡片） */
  knowledge?: KnowledgeRecall;
}

/** 调试会话中的单条消息（/api/conversation/debug_session 返回，按时间正序） */
export interface DebugMessage {
  message_id: string;
  role: 'user' | 'assistant';
  /**
   * question / answer / function_call / tool_response。
   * 可选：后端尚未下发该字段时按 answer 处理，恢复出来就是纯文本气泡。
   */
  message_type?: string;
  content: string;
  reasoning_content?: string;
  /** 工具消息的元信息（JSON 字符串，见 ToolCallExt） */
  ext?: string;
  created_at: number;
}

/** 调试会话视图：Agent IDE 打开时恢复上下文用；conversation_id="0" 表示还没有会话 */
export interface DebugSession {
  conversation_id: string;
  messages: DebugMessage[];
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
// 全部对齐 idl/knowledge/knowledge.thrift；枚举用 IDL 的 i32 取值（见该文件顶部的取值注释）

/** 知识库格式：0 文本 / 1 表格 / 2 图片 / 3 数据库（M1~M5 只用 0） */
export type FormatType = 0 | 1 | 2 | 3;
/** 知识库状态：0 初始化 / 1 生效 / 2 失效 */
export type KnowledgeStatus = 0 | 1 | 2;
/**
 * 文档状态。
 *
 * 契约值：0 处理中 / 1 生效 / 2 停用 / 3 已删 / 9 失败（IDL 里就是这套）。
 * ⚠️ 但后端列表接口目前会把**内部状态**原样返回：4 Chunking、-1 Init
 * （IDL 注释写着「内部还有 -1 Init 与 4 Chunking，对外统一映射为 Processing=0」，
 *   实现还没跟上）。这里如实列出来，由 docStatusMeta() 统一压成「处理中」，
 * 免得 UI 上冒出裸数字。
 */
export type DocumentStatus = 0 | 1 | 2 | 3 | 9 | 4 | -1 | 5;

/** 预切片（审阅态）：后端 review JSON 里的一条，未入库、不参与检索 */
export interface PreSliceInfo {
  seq: number;
  heading_path?: string;
  context_summary?: string;
  content: string;
}

/** 审阅页数据：status 0 处理中 / 1 可审阅 / 2 失败 / 3 已消费 */
export interface DocumentReviewData {
  document_id: number;
  status: number;
  engine?: string;
  markdown_chars?: number;
  slices: PreSliceInfo[];
}
/** 文档来源：0 本地上传 / 2 自定义文本 / 3 URL */
export type SourceType = 0 | 2 | 3;
/** 切片状态：0 处理中 / 1 生效 / 2 已停用 */
export type SliceStatus = 0 | 1 | 2;

export interface KnowledgeInfo {
  knowledge_id: number;
  /** ⚠️ 雪花 ID：JSON 边界是字符串（IDL 里标了 js_conv），不要当 number 处理 */
  space_id: string;
  name: string;
  description: string;
  icon_uri: string;
  format_type: FormatType;
  status: KnowledgeStatus;
  created_at: number;
  updated_at: number;
}

export interface DocumentInfo {
  document_id: number;
  knowledge_id: number;
  name: string;
  file_extension: string;
  document_type: number;
  /** 对象存储 key；纯文本文档为空 */
  uri: string;
  size: number;
  slice_count: number;
  char_count: number;
  source_type: SourceType;
  status: DocumentStatus;
  fail_reason: string;
  parse_engine: string;
  created_at: number;
  updated_at: number;
}

export interface SliceInfo {
  slice_id: number;
  document_id: number;
  knowledge_id: number;
  content: string;
  heading_path: string;
  sequence: number;
  status: SliceStatus;
  hit: number;
  created_at: number;
  updated_at: number;
}

/** 分页列表壳（对齐 IDL 的 DocumentListData / SliceListData） */
export interface DocumentListData {
  items: DocumentInfo[];
  total: number;
}

export interface SliceListData {
  items: SliceInfo[];
  total: number;
}

/** 检索测试：单条命中（IDL: DebugRetrieveHit） */
export interface DebugRetrieveHit {
  slice_id: number;
  document_id: number;
  score: number;
  /** 命中的正文片段（后端按 rune 截断，可能缺省） */
  content_preview?: string;
  /** 切片完整正文（后端已改为随命中一起返回；老响应没有就退回列表兜底） */
  content?: string;
}

/** 检索测试结果（IDL: DebugRetrieveData） */
export interface DebugRetrieveData {
  query: string;
  top_k: number;
  /** 各路召回：key 是路由名（M3 只有 dense；M4 起有 sparse / bm25），value 是该路命中 */
  routes: Record<string, DebugRetrieveHit[]>;
  /** 融合后的最终结果（M3 = dense 本身；M4 起是 RRF 结果） */
  fused: DebugRetrieveHit[];
  /** 各阶段耗时（毫秒），key 如 embed / search */
  timings_ms: Record<string, number>;
  /** 两路重叠度（M4 起后端返回）：dense_bm25 / dense_only / bm25_only */
  overlap?: Record<string, number>;
}

/** 解析策略（可选；不传则由后端套默认档） */
export interface ParsingStrategy {
  parsing_type?: number;
  image_extraction?: boolean;
  table_extraction?: boolean;
  image_ocr?: boolean;
}

/** 切片策略（可选；不传则由后端套默认档：400 token / 15% overlap / 按 Markdown 层级切） */
export interface ChunkStrategy {
  separator?: string;
  max_tokens?: number;
  remove_extra_spaces?: boolean;
  remove_urls_emails?: boolean;
  chunk_type?: number;
  caption_type?: number;
  overlap?: number;
  max_level?: number;
  save_title?: boolean;
}

/** 文档来源（二选一：先 uploadFile 拿 uri，或直接给纯文本） */
export interface DocumentSource {
  uri?: string;
  custom_content?: string;
}

// ---------- 插件 ----------

export type PluginSource = 'openapi' | 'curl' | 'manual';

/** 工具的一个参数：in 决定执行时落在 path / query / header / body 哪一侧 */
export interface ToolParameter {
  name: string;
  in: 'path' | 'query' | 'header' | 'body';
  type: string;
  required: boolean;
  description?: string;
}

export interface PluginTool {
  /** IDENTITY 业务 ID，从 1 开始；JSON 边界是 number（与 space_id 不同） */
  tool_id: number;
  plugin_id: number;
  name: string;
  /** 给模型看的用途说明 —— 决定它会不会被正确选用 */
  description: string;
  /** 参数摘要（列表展示用），如 city:string, count?:integer */
  params: string;
  /** 后端是必填 string，无值时空串 ''（不是 undefined） */
  method: string;
  /** 同上，无值时空串 '' */
  sub_url: string;
  /** 完整参数结构（详情/试运行用；列表接口不保证返回） */
  schema?: ToolParameter[];
}

/** 插件鉴权配置。明文 API Key 后端永不回传，只有脱敏值 */
export interface PluginAuth {
  type: 'none' | 'api_key';
  /** 脱敏展示用 */
  key_masked?: string;
}

export interface Plugin {
  /** IDENTITY 业务 ID，从 1 开始；JSON 边界是 number（与 space_id 不同） */
  plugin_id: number;
  /**
   * 雪花 ID，后端做了 JSON 字符串化。
   * 注意这是 string 而非 number：雪花值超过 JS 安全整数，
   * 当数字接收会在 JSON.parse 时静默丢精度，回传后查不到数据。
   */
  space_id: string;
  name: string;
  description: string;
  /** 当前用 emoji 承载 */
  icon_uri: string;
  source: PluginSource;
  /** 服务基址，从 OpenAPI 文档的 servers[0].url 解析得到；未解析到时为空串 '' */
  base_url: string;
  /** 导入时粘贴的 OpenAPI/cURL 原文，展开后可能很大，列表页不要渲染 */
  spec: string;
  tools: PluginTool[];
  auth: PluginAuth;
  created_at: number;
  updated_at: number;
}

// ---------- 数据库 ----------

export type FieldType = 'string' | 'integer' | 'number' | 'boolean' | 'time';

/**
 * 工具试运行结果：请求与响应都要回显。
 * 只看响应无法判断「参数拼错」还是「服务端出错」，所以请求也要给出来。
 */
export interface ToolDebugResult {
  /** HTTP 状态码；网络层失败时为 0 */
  status: number;
  cost_ms: number;
  request: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: string;
  };
  /** 工具返回体（原样文本，可能不是 JSON） */
  response: string;
  /** 失败原因（网络错误 / 超时 / 4xx 等） */
  error?: string;
}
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

// ---------- 调用轨迹（trajectory） ----------

/** 轨迹：某个 run 内的一条消息（时间正序） */
export interface TrajectoryMessage {
  message_id: string;
  role: 'user' | 'assistant';
  /** question / answer / function_call / tool_response */
  message_type: string;
  content: string;
  /** 思考过程（assistant 可选） */
  reasoning_content?: string;
  /**
   * 工具消息的元信息（JSON 字符串，见 ToolCallExt）。
   * 非工具消息不下发。解析失败时按「没有元信息」处理，不能让整页崩掉。
   */
  ext?: string;
  created_at: number;
}

/**
 * 轨迹：一次模型请求（后端 run_record 一行）。
 * 时间戳为 0 表示「尚未发生」：first_token_at=0 未收到首 token、
 * completed_at=0 未完成、failed_at=0 未失败。
 */
export interface TrajectoryRun {
  run_id: string;
  /** created / in_progress / completed / failed */
  status: string;
  model_id: string;
  /** 模型名；模型已删除时后端用快照兜底，仍可能为空 */
  model_name: string;
  provider_name?: string;
  /**
   * 上下文上限（tokens）。模型已从库中删除时缺省——此时上限无可靠来源，
   * 不要当成 0（0 会被读成「上限就是 0」）。
   */
  context_window?: number;
  max_output_tokens?: number;
  created_at: number;
  first_token_at: number;
  completed_at: number;
  failed_at: number;
  last_error?: string;
  /** 未上报时缺省，UI 显示「未报告」而不是 0 */
  input_tokens?: number;
  output_tokens?: number;
  /** 命中前缀缓存的输入 token（已含在 input_tokens 里）；未上报时缺省 */
  cache_read_tokens?: number;
  /** 本轮消息，时间正序 */
  messages: TrajectoryMessage[];
  /**
   * 本轮请求携带的历史消息条数。来自 run 落库时的请求快照，
   * 首轮对话是 0（真实值）；快照缺失时缺省（未知）。
   */
  history_count?: number;
  /** 后端组装历史时的轮数上限（当前固定 10） */
  history_rounds?: number;
  /** 落库时使用的模型名：模型被删除后靠它还原历史轨迹的模型列 */
  model_name_snapshot?: string;
  /** 本轮成本（微美元，1e-6 USD）。0 = 未定价或免费模型；缺省 = 更早的历史数据 */
  cost?: number;
  /** 落库时的定价快照（USD / 1M tokens）；缺省 = 未记录 */
  pricing?: ModelPricing;
}

/**
 * 单次 run 的执行片段（阶段 7 trace_span）：llm 每轮一条 / tool 每次一条 /
 * retrieval 每轮对话一条，按 start_at 升序（GET /api/conversation/trajectory/spans）。
 */
export interface TrajectorySpan {
  span_id: string;
  run_id: string;
  parent_span_id?: string;
  /** llm / tool / retrieval / node（预留） */
  span_type: string;
  name: string;
  /** ok / error / degraded */
  status: string;
  start_at: number;
  end_at: number;
  duration_ms: number;
  /** 仅 llm 片段下发 */
  prompt_tokens?: number;
  completion_tokens?: number;
  /** jsonb 原样字符串；解析失败按「没有 meta」处理 */
  meta?: string;
}
