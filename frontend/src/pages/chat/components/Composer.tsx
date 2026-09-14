import { Button, Tooltip } from 'antd';
import { Sender } from '@ant-design/x';
import { ArrowUpOutlined, ClearOutlined } from '@ant-design/icons';
import type { ModelInfo } from '@/service/types';
import { ContextMeter } from './ContextMeter';
import { ModelSelect } from './ModelSelect';
import type { ContextUsage } from './useChatComposer';

/**
 * 对话输入卡片（对齐 deepseek-harness 的 composer）：
 *
 *   ┌───────────────────────────────────────────┐
 *   │ 输入框（自动增高）                          │
 *   │  [清空上下文]              [模型 ▾] (用量) [↑] │
 *   └───────────────────────────────────────────┘
 *
 * 模型选择与上下文用量都收进卡片底部工具行，页面顶部不再承载模型切换。
 * 复用 @ant-design/x 的 Sender 承担输入/自动增高/Enter 提交，
 * 通过 footer 槽位挂载工具行。
 */
export function Composer({
  models,
  modelId,
  onModelChange,
  usage,
  value,
  onChange,
  onSubmit,
  streaming,
  onClear,
  disabled,
}: {
  models: ModelInfo[];
  modelId?: string;
  onModelChange: (modelId: string) => void;
  usage: ContextUsage;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  streaming: boolean;
  onClear: () => void;
  /** 无模型可选时整体禁用 */
  disabled?: boolean;
}) {
  const noModel = models.length === 0;

  const placeholder = noModel
    ? '请先在「模型服务」添加并启用模型'
    : streaming
      ? '回复中…'
      : '给模型发送消息，Enter 发送 · Shift + Enter 换行';

  return (
    <div className="chat-composer">
      <Sender
        rootClassName="chat-composer-sender"
        value={value}
        onChange={onChange}
        onSubmit={onSubmit}
        loading={streaming}
        disabled={disabled || noModel}
        placeholder={placeholder}
        submitType="enter"
        autoSize={{ minRows: 1, maxRows: 8 }}
        footer={() => (
          <div className="chat-composer-row">
            <div className="chat-composer-tools">
              <Tooltip title="清空上下文（保留会话，旧消息归档）">
                <Button
                  type="text"
                  size="small"
                  className="chat-tool-btn"
                  icon={<ClearOutlined />}
                  disabled={streaming || usage.messageCount === 0}
                  onClick={onClear}
                />
              </Tooltip>
            </div>

            <div className="chat-composer-trailing">
              <ModelSelect
                models={models}
                value={modelId}
                onChange={onModelChange}
                disabled={streaming}
              />
              <ContextMeter usage={usage} />
              <Tooltip title={streaming ? '回复中…' : '发送'}>
                <button
                  type="button"
                  className="chat-send-btn"
                  aria-label="发送"
                  disabled={streaming || noModel || !value.trim()}
                  onClick={() => onSubmit(value)}
                >
                  <ArrowUpOutlined />
                </button>
              </Tooltip>
            </div>
          </div>
        )}
      />
    </div>
  );
}

export default Composer;
