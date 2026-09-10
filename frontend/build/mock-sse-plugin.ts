import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { loadEnv } from 'vite';

/**
 * SSE 流式接口的 dev mock（对话 + 工作流试运行）。
 *
 * 为什么不放进 MSW：MSW 的 Service Worker 桥接对流式 ReadableStream 的支持
 * 不稳定（流中途停摆）。这里用 Vite 中间件直接以标准 Node HTTP 流式返回，
 * 与真实后端的 SSE 语义完全一致；关闭 mock（VITE_ENABLE_MOCK=false）时本
 * 中间件不生效，/api/* 走 proxy 到 Go 后端。
 *
 * 事件契约（与后端一致）：
 * - 对话：conversation.chat.created → conversation.message.delta×N
 *   → conversation.message.completed → conversation.chat.completed → done
 * - 试运行：workflow.run.started → (workflow.node.started → workflow.node.succeeded)×N
 *   → workflow.run.succeeded → done
 */

const SSE_EVENTS = {
  CHAT_CREATED: 'conversation.chat.created',
  MESSAGE_DELTA: 'conversation.message.delta',
  MESSAGE_COMPLETED: 'conversation.message.completed',
  CHAT_COMPLETED: 'conversation.chat.completed',
  CHAT_FAILED: 'conversation.chat.failed',
  REASONING_DELTA: 'conversation.message.reasoning_delta',
  REASONING_COMPLETED: 'conversation.message.reasoning_completed',
  DONE: 'done',
} as const;

/** 与 mocks/data.ts 的种子数据保持一致的精简表（仅取名字用于回复文案） */
const BOT_NAMES: Record<number, string> = {
  1: '天气小助手',
  2: '周报生成器',
  3: '英语口语教练',
  4: '产品手册问答',
};

/** 挂载了工作流的 bot（mock 简化：id -> 工作流节点序列） */
const BOT_WORKFLOWS: Record<number, { title: string; nodes: string[] }> = {
  2: { title: '周报生成工作流', nodes: ['清洗文本', '校验内容', '生成周报'] },
};

function buildAnswer(botId: number, content: string): string {
  const name = BOT_NAMES[botId] ?? '智能体';
  let answer =
    `收到！你说的是：**「${content}」**\n\n` +
    `我是「${name}」（Mock 回复，用于前端联调；后端接入后，这里会变成真实大模型的流式输出）。\n\n` +
    `这条消息正在通过 SSE 逐段推送 —— 如果你能看到文字逐步出现，说明流式链路没问题。` +
    `Markdown 渲染支持 **加粗**、_斜体_、表格与代码块：\n\n` +
    `| 项目 | 状态 |\n| --- | --- |\n| SSE 流式 | ✅ |\n| Markdown | ✅ |\n\n`;
  if (/代码|code|示例/i.test(content)) {
    answer += '```python\nprint("Hello, MiniCoze!")\n```\n\n';
  }
  answer += '还想测点什么？';
  return answer;
}

/** 依据用户输入生成一段"思考过程"文本（Mock，用于前端演示 reasoning 流式展示） */
function buildReasoning(content: string): string {
  return (
    `用户的问题是：「${content.slice(0, 40)}」。\n` +
    `我需要先拆解意图：判断是否涉及外部数据或既定流程，再决定是直接回答还是走工作流/技能。\n` +
    `确认无需调用额外工具，直接基于内置知识组织一段简洁、结构化的回复。`
  );
}

/** 对话页（conversation 模式）的 Mock 回复文案 */
function buildConversationAnswer(content: string): string {
  return (
    `收到！你说的是：**「${content}」**\n\n` +
    `这是「对话页」的 Mock 回复（阶段 3：裸模型对话联调）。\n\n` +
    `后端对话接口完成后，这里会切换为真实大模型的流式输出。` +
    `当前这条消息同样在验证 SSE 流式链路与 Markdown 渲染：\n\n` +
    `\`\`\`python\nprint("Hello, MiniCoze!")\n\`\`\`\n\n` +
    `继续测点什么？`
  );
}

/** 试运行请求里的节点（graph.nodes 的最小子集） */
interface TestRunNode {
  id: string;
  type: string;
  data?: Record<string, unknown>;
}

/** 按节点类型生成一份"执行输出"，语义上贴近真实节点的产物 */
function fakeNodeOutputs(type: string, data: Record<string, unknown>) {
  switch (type) {
    case 'start':
      return { ...(data.inputs as Record<string, unknown>) };
    case 'llm':
      return {
        answer: `（Mock LLM）已按提示词处理输入：${String(data.prompt ?? '').slice(0, 40)}…`,
      };
    case 'code':
      return { lines: 3, stdout: '（Mock 代码节点）执行成功' };
    case 'condition':
      return { result: true, branch: 'if' };
    case 'knowledge':
      return {
        chunks: [
          { content: '（Mock 命中片段 1）' },
          { content: '（Mock 命中片段 2）' },
        ],
      };
    case 'database':
      return { rows: 5 };
    case 'plugin':
      return { result: '（Mock 插件返回）ok' };
    case 'intent':
      return { intent: 'query_weather', confidence: 0.92 };
    case 'text':
      return { text: '（Mock 文本处理结果）模板渲染完成' };
    case 'variable-assign':
      return { assigned: true };
    case 'variable-agg':
      return { value: '（Mock 聚合输出）分支 A 的结果' };
    case 'http':
      return { status: 200, body: { ok: true, mock: true } };
    case 'message':
      return { delivered: true };
    case 'end':
      return { report: '（Mock 工作流最终输出）一切正常 ✅' };
    default:
      return {};
  }
}

/** 按文档顺序模拟执行，返回 nodeId -> outputs */
function simulateNodes(
  nodes: TestRunNode[],
  inputs: Record<string, unknown>,
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const n of nodes) {
    const base = fakeNodeOutputs(n.type, n.data ?? {});
    out[n.id] = n.type === 'start' ? { ...base, ...inputs } : base;
  }
  return out;
}

/** 读取请求体 JSON 的公共函数 */
function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => (raw += chunk.toString('utf-8')));
    req.on('end', () => resolve(raw));
    req.on('error', () => resolve(''));
  });
}

/** 建立标准 SSE 响应头与 send 函数 */
function createSse(res: ServerResponse) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
  });
  return (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
}

export function mockSsePlugin(): Plugin {
  return {
    name: 'minicoze-mock-sse',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '');
      if (env.VITE_ENABLE_MOCK !== 'true') return;

      server.middlewares.use('/api/chat/stream', (req, res) => {
        void readBody(req).then(async (raw) => {
          let botId = 0;
          let conversationId = '';
          let content = '';
          try {
            const parsed = JSON.parse(raw) as {
              bot_id?: number;
              conversation_id?: string;
              content?: string;
            };
            botId = Number(parsed.bot_id);
            conversationId = String(parsed.conversation_id ?? '');
            content = String(parsed.content ?? '');
          } catch {
            // 非法请求体也按空内容处理，保持 mock 宽容
          }

          const send = createSse(res);
          const chatId = `chat_${Date.now().toString(36)}`;
          const msgId = `msg_${Date.now().toString(36)}`;
          // 对话页模式（带 conversation_id）与 bot 调试模式的回复文案区分
          const answer = conversationId
            ? buildConversationAnswer(content)
            : buildAnswer(botId, content);
          const chunks = answer.match(/[\s\S]{1,10}/g) ?? [];
          let aborted = false;
          res.on('close', () => {
            aborted = true;
          });
          const sleep = (ms: number) =>
            new Promise<void>((r) => setTimeout(r, ms));

          send(SSE_EVENTS.CHAT_CREATED, { chat_id: chatId });

          // 思考过程（reasoning）：先流式下发一段"思考"再进入正文，模拟真实大模型先推理后作答。
          const reasoning = buildReasoning(content);
          const reasoningChunks = reasoning.match(/[\s\S]{1,8}/g) ?? [];
          for (let r = 0; r < reasoningChunks.length; r++) {
            if (aborted) return;
            send(SSE_EVENTS.REASONING_DELTA, {
              id: msgId,
              role: 'assistant',
              type: 'reasoning',
              content: reasoningChunks[r],
            });
            await sleep(18);
          }
          if (aborted) return;
          send(SSE_EVENTS.REASONING_COMPLETED, {
            id: msgId,
            reasoning,
          });

          // 挂载了工作流的 bot：先流式下发节点执行过程（verbose 事件）
          const wf = conversationId ? undefined : BOT_WORKFLOWS[botId];
          if (wf) {
            for (const nodeName of wf.nodes) {
              if (aborted) return;
              send('workflow.node.started', {
                node_id: nodeName,
                title: nodeName,
                workflow: wf.title,
              });
              await sleep(350);
              if (aborted) return;
              send('workflow.node.succeeded', {
                node_id: nodeName,
                title: nodeName,
                workflow: wf.title,
                outputs: { ok: true },
              });
              await sleep(150);
            }
          }

          for (let i = 0; i < chunks.length; i++) {
            if (aborted) return;
            send(SSE_EVENTS.MESSAGE_DELTA, {
              id: msgId,
              role: 'assistant',
              type: 'answer',
              content: chunks[i],
            });
            await sleep(24);
          }
          if (aborted) return;

          send(SSE_EVENTS.MESSAGE_COMPLETED, {
            id: msgId,
            role: 'assistant',
            type: 'answer',
            content: answer,
          });
          send(SSE_EVENTS.CHAT_COMPLETED, {
            chat_id: chatId,
            status: 'completed',
          });
          send(SSE_EVENTS.DONE, '[DONE]');
          res.end();
        });
      });

      // 工作流试运行：按文档顺序模拟逐节点执行。
      // 前端把画布 JSON（graph）与开始节点输入一并传上来。
      server.middlewares.use('/api/workflow/test-run', (req, res) => {
        void readBody(req).then((raw) => {
          let nodes: TestRunNode[] = [];
          let inputs: Record<string, unknown> = {};
          try {
            const parsed = JSON.parse(raw) as {
              graph?: { nodes?: TestRunNode[] };
              inputs?: Record<string, unknown>;
            };
            nodes = parsed.graph?.nodes ?? [];
            inputs = parsed.inputs ?? {};
          } catch {
            // 空图按空跑处理
          }

          const send = createSse(res);
          const runId = `run_${Date.now().toString(36)}`;
          send('workflow.run.started', { run_id: runId });

          const outputs = simulateNodes(nodes, inputs);
          const t0 = Date.now();
          let i = 0;
          let failed = false;
          const timer = setInterval(() => {
            if (failed || i >= nodes.length) {
              clearInterval(timer);
              if (failed) {
                send('workflow.run.failed', {
                  run_id: runId,
                  total_duration_ms: Date.now() - t0,
                });
              } else {
                send('workflow.run.succeeded', {
                  run_id: runId,
                  outputs,
                  total_duration_ms: Date.now() - t0,
                });
              }
              send(SSE_EVENTS.DONE, '[DONE]');
              res.end();
              return;
            }
            const node = nodes[i];
            const duration = 120 + Math.floor(Math.random() * 500);
            send('workflow.node.started', {
              node_id: node.id,
              title: node.data?.title ?? node.type,
              type: node.type,
            });
            setTimeout(() => {
              // 演示失败场景:条件节点表达式为空时执行失败(供「重试」演示)
              const isInvalidCondition =
                node.type === 'condition' &&
                !String(node.data?.expression ?? '').trim();
              if (isInvalidCondition) {
                failed = true;
                send('workflow.node.failed', {
                  node_id: node.id,
                  title: node.data?.title ?? node.type,
                  type: node.type,
                  error: '条件表达式不能为空',
                  duration_ms: duration,
                });
                return;
              }
              send('workflow.node.succeeded', {
                node_id: node.id,
                title: node.data?.title ?? node.type,
                type: node.type,
                outputs: outputs[node.id] ?? {},
                duration_ms: duration,
              });
            }, 60);
            i += 1;
          }, 420);

          res.on('close', () => clearInterval(timer));
        });
      });
    },
  };
}
