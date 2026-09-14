import { Dropdown } from 'antd';
import { CheckOutlined, DownOutlined } from '@ant-design/icons';
import type { ModelInfo } from '@/service/types';

/**
 * composer 内的模型位（对齐 deepseek-harness 的 composer 模型控件）：
 * 底部工具行上的一个轻量文本触发器，点击弹出按供应商分组的模型目录。
 * 切换即「中途换模型」——下一轮对话生效，历史保留。
 */
export function ModelSelect({
  models,
  value,
  onChange,
  disabled,
}: {
  models: ModelInfo[];
  value?: string;
  onChange: (modelId: string) => void;
  disabled?: boolean;
}) {
  // 按供应商分组（provider_name 由 /model/list join 返回）
  const groups = new Map<string, ModelInfo[]>();
  for (const m of models) {
    const key = m.provider_name || '其他供应商';
    const bucket = groups.get(key);
    if (bucket) bucket.push(m);
    else groups.set(key, [m]);
  }

  const current = models.find((m) => m.model_id === value);

  const items = [...groups.entries()].map(([provider, list]) => ({
    key: provider,
    type: 'group' as const,
    label: provider,
    children: list.map((m) => ({
      key: m.model_id,
      label: (
        <span className="chat-model-item">
          <span className="chat-model-item-name">
            {m.display_name || m.name}
          </span>
          {m.model_id === value && (
            <CheckOutlined className="chat-model-item-check" />
          )}
        </span>
      ),
    })),
  }));

  return (
    <Dropdown
      trigger={['click']}
      disabled={disabled || models.length === 0}
      menu={{
        items,
        selectedKeys: value ? [value] : [],
        onClick: ({ key }) => onChange(key),
        className: 'chat-model-menu',
      }}
    >
      <button
        type="button"
        className="chat-select"
        disabled={disabled || models.length === 0}
        aria-label="选择模型"
      >
        <span className="chat-select-label">
          {current ? current.display_name || current.name : '选择模型'}
        </span>
        <DownOutlined className="chat-select-caret" />
      </button>
    </Dropdown>
  );
}

export default ModelSelect;
