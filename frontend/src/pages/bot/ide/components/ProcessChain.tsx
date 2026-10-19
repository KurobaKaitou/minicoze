import type { ChatToolCall } from '@/service/types';
import { formatDuration } from '../trajectory/format';

/**
 * 工具调用 → ThoughtChain 的一个节点（回滚版：一次调用一张独立卡片，
 * 不再和知识库召回串成过程链）。
 */

const TOOL_CHAIN_STATUS = {
  running: 'loading',
  success: 'success',
  fail: 'error',
} as const;

const TOOL_STATUS_LABEL = {
  running: '调用中',
  success: '成功',
  fail: '失败',
} as const;

export function toolStepItem(tool: ChatToolCall) {
  const label = tool.toolName || tool.callName || '未知工具';
  const body: React.ReactNode[] = [];
  if (tool.arguments) {
    body.push(
      <pre key="arguments" className="tool-pre">
        {tool.arguments}
      </pre>,
    );
  }
  if (tool.error) {
    body.push(
      <pre key="error" className="tool-pre tool-pre-error">
        {tool.error}
      </pre>,
    );
  }
  if (tool.result != null && tool.result !== '') {
    body.push(
      <pre key="result" className="tool-pre">
        {tool.result}
      </pre>,
    );
  }

  return {
    key: tool.callId || label,
    status: TOOL_CHAIN_STATUS[tool.status],
    // 运行中让标题呼吸：没有别的进度信号，不动一下分不清「在跑」还是「卡住」
    blink: tool.status === 'running',
    collapsible: true,
    title: (
      <span className="tool-chain-title">
        <span className="tool-chain-name">{label}</span>
        <span className={`tool-chain-state tool-chain-state-${tool.status}`}>
          {TOOL_STATUS_LABEL[tool.status]}
        </span>
        {typeof tool.costMs === 'number' && tool.costMs > 0 && (
          <span className="tool-chain-cost">{formatDuration(tool.costMs)}</span>
        )}
      </span>
    ),
    description: tool.pluginName,
    content:
      body.length > 0 ? <div className="tool-chain-body">{body}</div> : undefined,
  };
}
