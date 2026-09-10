import { botHandlers } from './bot';
import { conversationHandlers } from './conversation';
import { developHandlers } from './develop';
import { databaseHandlers } from './database';
import { knowledgeHandlers } from './knowledge';
import { miscHandlers } from './misc';
import { modelHandlers } from './model';
import { pluginHandlers } from './plugin';
import { promptHandlers } from './prompt';
import { workflowHandlers } from './workflow';

// 对话/试运行 SSE 不在这里 mock：ReadableStream 经 MSW SW 桥接会中途停摆，
// 改由 build/mock-sse-plugin.ts（Vite dev 中间件）提供，语义与真实后端一致。
export const handlers = [
  ...miscHandlers,
  ...botHandlers,
  ...conversationHandlers,
  ...modelHandlers,
  ...workflowHandlers,
  ...knowledgeHandlers,
  ...pluginHandlers,
  ...databaseHandlers,
  ...promptHandlers,
  ...developHandlers,
];
