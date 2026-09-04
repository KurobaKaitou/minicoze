import { useMemo, useState } from 'react';
import type { NodePanelRenderProps } from '@flowgram.ai/free-node-panel-plugin';
import { Input } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { ADDABLE_NODE_TYPES, NODE_KIND_META } from './nodes/constants';

/**
 * 添加节点面板 renderer：
 * 由 createFreeNodePanelPlugin 注册，service 负责：
 * 定位（画布坐标锚点）/ 创建节点 / 建立连线 / 偏移后续节点。
 * 本组件只负责展示候选节点并回调 onSelect。
 */
export function NodeAddPanel(props: NodePanelRenderProps) {
  const { onSelect, onClose } = props;
  const [keyword, setKeyword] = useState('');

  const list = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return ADDABLE_NODE_TYPES;
    return ADDABLE_NODE_TYPES.filter(
      (type) =>
        NODE_KIND_META[type].title.toLowerCase().includes(kw) ||
        type.includes(kw),
    );
  }, [keyword]);

  return (
    <div className="node-add-panel" onMouseDown={(e) => e.stopPropagation()}>
      <div className="node-add-panel-head">
        <Input
          size="small"
          prefix={<SearchOutlined />}
          placeholder="搜索节点"
          autoFocus
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
          }}
        />
      </div>
      <div className="node-add-panel-list">
        {list.map((type) => {
          const meta = NODE_KIND_META[type];
          return (
            <div
              key={type}
              className="node-add-panel-item"
              onClick={() =>
                onSelect({
                  nodeType: type,
                  selectEvent: {} as React.MouseEvent,
                })
              }
            >
              <span
                className="node-add-panel-icon"
                style={{ background: meta.color }}
              >
                {meta.icon}
              </span>
              <div>
                <div className="node-add-panel-title">{meta.title}</div>
                <div className="node-add-panel-desc">{meta.description}</div>
              </div>
            </div>
          );
        })}
        {list.length === 0 && (
          <div className="node-add-panel-empty">没有匹配的节点</div>
        )}
      </div>
    </div>
  );
}

export default NodeAddPanel;
