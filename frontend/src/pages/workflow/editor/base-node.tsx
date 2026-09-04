import {
  useClientContext,
  useNodeRender,
  WorkflowPortRender,
} from '@flowgram.ai/free-layout-editor';
import { Button, Tooltip } from 'antd';
import {
  CopyOutlined,
  DeleteOutlined,
  ExpandOutlined,
} from '@ant-design/icons';
import { nodePanelBus } from './node-events';
import type { WorkflowGraphJSON } from '@/service/types';

/**
 * 节点外壳：负责拖拽、选中、端口渲染、hover 工具条。
 * 参照 FlowGram 官方 demo 的 NodeWrapper 模式。
 */
export function BaseNode() {
  const nodeRender = useNodeRender();
  const ctx = useClientContext();
  const form = nodeRender.form;
  const { node, deleteNode, readonly } = nodeRender;
  // 画布节点是独立 React root，经模块总线把 form 与类型传给 React 层 Drawer
  const openDetail = () =>
    nodePanelBus.openDetail?.(String(node.id), form, String(node.flowNodeType));

  const copyNode = () => {
    // 复制 = 读取节点 JSON → 偏移 40px 创建副本
    const json = ctx.document.toJSON() as WorkflowGraphJSON;
    const source = json.nodes.find((n) => n.id === String(node.id));
    if (!source) return;
    ctx.document.createWorkflowNodeByType(
      source.type,
      { x: source.position.x + 40, y: source.position.y + 40 },
      { data: { ...source.data, title: `${source.data?.title ?? ''} 副本` } },
    );
  };

  return (
    <NodeWrapper
      nodeRender={nodeRender}
      onCopy={copyNode}
      onDelete={deleteNode}
      onOpenDetail={openDetail}
      readonly={readonly}
    >
      {form?.render()}
    </NodeWrapper>
  );
}

interface NodeWrapperProps {
  nodeRender: ReturnType<typeof useNodeRender>;
  children: React.ReactNode;
  onCopy: () => void;
  onDelete: () => void;
  onOpenDetail: () => void;
  readonly: boolean;
}

function NodeWrapper({
  nodeRender,
  children,
  onCopy,
  onDelete,
  onOpenDetail,
  readonly,
}: NodeWrapperProps) {
  const {
    node,
    selected,
    startDrag,
    ports,
    selectNode,
    nodeRef,
    onFocus,
    onBlur,
  } = nodeRender;

  const portsRender = ports.map((p) => (
    <WorkflowPortRender key={p.id} entity={p} />
  ));

  return (
    <>
      <div
        ref={nodeRef}
        className={`mc-node${selected ? ' selected' : ''}`}
        draggable
        onDragStart={(e) => startDrag(e)}
        onClick={(e) => selectNode(e)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onOpenDetail();
        }}
        onFocus={onFocus}
        onBlur={onBlur}
        data-node-id={String(node.id)}
        data-node-selected={String(selected)}
      >
        {children}
        {!readonly && (
          <div
            className="mc-node-toolbar"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <Tooltip title="详细配置">
              <Button
                size="small"
                type="text"
                icon={<ExpandOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDetail();
                }}
              />
            </Tooltip>
            <Tooltip title="复制节点">
              <Button
                size="small"
                type="text"
                icon={<CopyOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  onCopy();
                }}
              />
            </Tooltip>
            <Tooltip title="删除节点">
              <Button
                size="small"
                type="text"
                danger
                icon={<DeleteOutlined />}
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
              />
            </Tooltip>
          </div>
        )}
      </div>
      {portsRender}
    </>
  );
}
