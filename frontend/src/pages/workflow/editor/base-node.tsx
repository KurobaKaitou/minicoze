import { useEffect } from 'react';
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
import { useRunStatusStore } from '@/stores/run-status';
import type { WorkflowGraphJSON } from '@/service/types';

/** 需要更宽画布的节点类型（表单字段多的类型，避免下拉/文本域被挤成一条缝） */
const WIDE_TYPES = new Set(['llm', 'knowledge', 'plugin', 'code', 'http']);

/**
 * 节点外壳：拖拽、选中、端口渲染、hover 工具条（悬浮于节点外顶部，不遮挡内容）。
 * 拖拽手柄 = 节点头部；内容区 mousedown 已阻断。
 */
export function BaseNode() {
  const nodeRender = useNodeRender();
  const ctx = useClientContext();
  const form = nodeRender.form;
  const { node, deleteNode, readonly } = nodeRender;

  const type = String(node.flowNodeType);
  const nodeId = String(node.id);

  // 登记「打开详情」闭包：右键菜单等画布外部入口按 nodeId 唤起详情面板
  useEffect(() => {
    nodePanelBus.detailOpeners.set(nodeId, () =>
      nodePanelBus.openDetail?.(nodeId, form, type),
    );
    return () => {
      nodePanelBus.detailOpeners.delete(nodeId);
    };
  }, [nodeId, form, type]);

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
      nodeType={type}
      wide={WIDE_TYPES.has(type)}
      onCopy={copyNode}
      onDelete={deleteNode}
      onOpenDetail={() =>
        nodePanelBus.openDetail?.(String(node.id), form, type)
      }
      readonly={readonly}
    >
      {form?.render()}
    </NodeWrapper>
  );
}

interface NodeWrapperProps {
  nodeRender: ReturnType<typeof useNodeRender>;
  children: React.ReactNode;
  nodeType: string;
  wide: boolean;
  onCopy: () => void;
  onDelete: () => void;
  onOpenDetail: () => void;
  readonly: boolean;
}

function NodeWrapper({
  nodeRender,
  children,
  nodeType,
  wide,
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

  // 试运行结果高亮（test-run 写入 store；关闭抽屉/重跑清空）
  const runStatus = useRunStatusStore((s) => s.statuses[String(node.id)]);

  const portsRender = ports.map((p) => (
    <WorkflowPortRender key={p.id} entity={p} />
  ));

  const runStatusName =
    runStatus === undefined
      ? undefined
      : runStatus === 1
        ? 'success'
        : runStatus === 2
          ? 'failed'
          : runStatus === 3
            ? 'skipped'
            : 'running';

  return (
    <>
      {!readonly && selected && (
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
      <div
        ref={nodeRef}
        className={`mc-node${selected ? ' selected' : ''}${wide ? ' is-wide' : ''}`}
        data-node-id={String(node.id)}
        data-node-type={nodeType}
        data-node-selected={String(selected)}
        data-run-status={runStatusName}
        draggable
        onDragStart={(e) => startDrag(e)}
        onClick={(e) => selectNode(e)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onOpenDetail();
        }}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {children}
      </div>
      {portsRender}
    </>
  );
}
