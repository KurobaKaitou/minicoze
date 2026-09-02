import {
  useNodeRender,
  WorkflowPortRender,
  type WorkflowNodeEntity,
} from '@flowgram.ai/free-layout-editor';

/**
 * 节点外壳：负责拖拽、选中、端口渲染。
 * 参照 FlowGram 官方 demo 的 NodeWrapper 模式。
 */
export function BaseNode({ node: _node }: { node: WorkflowNodeEntity }) {
  const nodeRender = useNodeRender();
  const form = nodeRender.form;

  return (
    <NodeWrapper nodeRender={nodeRender}>
      {form?.render()}
    </NodeWrapper>
  );
}

interface NodeWrapperProps {
  nodeRender: ReturnType<typeof useNodeRender>;
  children: React.ReactNode;
}

function NodeWrapper({ nodeRender, children }: NodeWrapperProps) {
  const {
    node,
    selected,
    startDrag,
    ports,
    selectNode,
    nodeRef,
    onFocus,
    onBlur,
    readonly,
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
        onFocus={onFocus}
        onBlur={onBlur}
        data-node-id={String(node.id)}
        data-node-selected={String(selected)}
      >
        {children}
      </div>
      {!readonly && portsRender}
    </>
  );
}
