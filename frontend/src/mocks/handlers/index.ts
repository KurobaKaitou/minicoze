import { authHandlers } from './auth';
import { botHandlers } from './bot';
import { miscHandlers } from './misc';
import { modelHandlers } from './model';
import { workflowHandlers } from './workflow';

// 对话/试运行 SSE 不在这里 mock：ReadableStream 经 MSW SW 桥接会中途停摆，
// 改由 build/mock-sse-plugin.ts（Vite dev 中间件）提供，语义与真实后端一致。
export const handlers = [
  ...authHandlers,
  ...miscHandlers,
  ...botHandlers,
  ...modelHandlers,
  ...workflowHandlers,
];
