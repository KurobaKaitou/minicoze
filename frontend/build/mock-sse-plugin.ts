import type { Plugin } from 'vite';
import { loadEnv } from 'vite';

/**
 * SSE 流式对话的 dev mock。
 *
 * 为什么不放进 MSW：MSW 的 Service Worker 桥接对流式 ReadableStream 的支持
 * 不稳定（流中途停摆）。这里用 Vite 中间件直接以标准 Node HTTP 流式返回，
 * 与真实后端的 SSE 语义完全一致；关闭 mock（VITE_ENABLE_MOCK=false）时本
 * 中间件不生效，/api/chat/stream 走 proxy 到 Go 后端。
 *
 * 事件契约（与后端一致）：
 *   conversation.chat.created → conversation.message.delta×N
 *   → conversation.message.completed → conversation.chat.completed → done
 */

const SSE_EVENTS = {
  CHAT_CREATED: 'conversation.chat.created',
  MESSAGE_DELTA: 'conversation.message.delta',
  MESSAGE_COMPLETED: 'conversation.message.completed',
  CHAT_COMPLETED: 'conversation.chat.completed',
  CHAT_FAILED: 'conversation.chat.failed',
  DONE: 'done',
} as const;

/** 与 mocks/data.ts 的种子数据保持一致的精简表（仅取名字用于回复文案） */
const BOT_NAMES: Record<number, string> = {
  1: '天气小助手',
  2: '周报生成器',
  3: '英语口语教练',
  4: '产品手册问答',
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

export function mockSsePlugin(): Plugin {
  return {
    name: 'minicoze-mock-sse',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '');
      if (env.VITE_ENABLE_MOCK !== 'true') return;

      server.middlewares.use('/api/chat/stream', (req, res) => {
        let raw = '';
        req.on('data', (chunk: Buffer) => (raw += chunk.toString('utf-8')));
        req.on('error', () => res.destroy());
        req.on('end', () => {
          let botId = 0;
          let content = '';
          try {
            const parsed = JSON.parse(raw) as {
              bot_id?: number;
              content?: string;
            };
            botId = Number(parsed.bot_id);
            content = String(parsed.content ?? '');
          } catch {
            // 非法请求体也按空内容处理，保持 mock 宽容
          }

          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
          });

          const send = (event: string, data: unknown) => {
            res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
          };

          const chatId = `chat_${Date.now().toString(36)}`;
          const msgId = `msg_${Date.now().toString(36)}`;
          const answer = buildAnswer(botId, content);
          const chunks = answer.match(/[\s\S]{1,10}/g) ?? [];

          send(SSE_EVENTS.CHAT_CREATED, { chat_id: chatId });

          let i = 0;
          const timer = setInterval(() => {
            if (i >= chunks.length) {
              clearInterval(timer);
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
              return;
            }
            send(SSE_EVENTS.MESSAGE_DELTA, {
              id: msgId,
              role: 'assistant',
              type: 'answer',
              content: chunks[i],
            });
            i += 1;
          }, 24);

          // 客户端断开时停止推送（注意：req 的 close 在 body 读完即触发，
          // 必须监听 res 的 close，否则定时器会在第一个事件后被清掉）
          res.on('close', () => clearInterval(timer));
        });
      });
    },
  };
}
