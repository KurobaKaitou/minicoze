import { useMemo, useState } from 'react';
import type { NodePanelRenderProps } from '@flowgram.ai/free-node-panel-plugin';
import { Input } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { NODE_KIND_META } from './nodes/constants';
import { filterNodeGroups } from './node-groups';

/**
 * 添加节点面板 renderer：
 * 由 createFreeNodePanelPlugin 注册，service 负责：
 * 定位（画布坐标锚点）/ 创建节点 / 建立连线 / 偏移后续节点。
 * 本组件只负责展示候选节点并回调 onSelect（与右键菜单同款搜索 + 分组）。
 */
export function NodeAddPanel(props: NodePanelRenderProps) {
  const { onSelect, onClose } = props;
  const [keyword, setKeyword] = useState('');

  const groups = useMemo(
    () => filterNodeGroups(keyword, (type) => NODE_KIND_META[type]),
    [keyword],
  );
  const total = groups.reduce((n, g) => n + g.types.length, 0);

  return (
    <div className="node-add-panel" onMouseDown={(e) => e.stopPropagation()}>
      <div className="node-add-panel-head">
        <Input
          size="small"
          prefix={<SearchOutlined />}
          placeholder="搜索节点"
          autoFocus
          allowClear
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') onClose();
          }}
        />
      </div>
      <div className="node-add-panel-list">
        {groups.map((group) => (
          <div key={group.key} className="node-add-panel-group">
            <div className="node-add-panel-group-title">{group.title}</div>
            {group.types.map((type) => {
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
                    <div className="node-add-panel-desc">
                      {meta.description}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        {total === 0 && (
          <div className="node-add-panel-empty">没有匹配的节点</div>
        )}
      </div>
    </div>
  );
}

export default NodeAddPanel;
