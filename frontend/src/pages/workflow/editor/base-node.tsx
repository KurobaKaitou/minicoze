import { useEffect } from 'react';
import {
  useClientContext,
  useNodeRender,
  WorkflowPortRender,
} from '@flowgram.ai/free-layout-editor';
import { Button, Tooltip } from 'antd';
import {
  CheckCircleFilled,
  CloseCircleFilled,
  CopyOutlined,
  DeleteOutlined,
  ExpandOutlined,
  LoadingOutlined,
  MinusCircleFilled,
} from '@ant-design/icons';
import { nodePanelBus } from './node-events';
import { NODE_KIND_META, type WorkflowNodeTypeValue } from './nodes/constants';
import { useRunStatusStore } from '@/stores/run-status';
import type { WorkflowGraphJSON } from '@/service/types';

/** Dify 风格摘要卡类型：画布只读展示，编辑进右侧面板 → 窄卡 */
const SUMMARY_TYPES = new Set([
  'llm',
  'knowledge',
  'plugin',
  'code',
  'http',
  'intent',
  'database',
]);

/**
 * 节点外壳：拖拽、选中、端口渲染、hover 工具条（悬浮于节点外顶部，不遮挡内容）。
 * 拖拽手柄 = 节点头部；内容区 mousedown 已阻断。
 */

/** 便签色卡（key 落 data.color，CSS 按色上底色） */
const NOTE_COLORS = [
  { key: 'yellow', label: '黄' },
  { key: 'green', label: '绿' },
  { key: 'blue', label: '蓝' },
  { key: 'pink', label: '粉' },
];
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

  /**
   * 删除/复制守卫：FlowGram 的 deleteDisable/copyDisable 只在键盘 Delete 命令里
   * 被检查（document.canRemove），useNodeRender.deleteNode 是裸 dispose()；
   * 开始/结束这类系统节点删了就加不回来，所有自定义入口必须先过守卫。
   */
  const deleteGuarded = () => {
    if (!ctx.document.canRemove(node)) return;
    deleteNode();
  };
  const copyGuarded = () => {
    if (node.getNodeMeta().copyDisable) return;
    copyNode();
  };

  return (
    <NodeWrapper
      nodeRender={nodeRender}
      nodeType={type}
      compact={SUMMARY_TYPES.has(type)}
      onCopy={copyGuarded}
      onDelete={deleteGuarded}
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
  compact: boolean;
  onCopy: () => void;
  onDelete: () => void;
  onOpenDetail: () => void;
  readonly: boolean;
}

function NodeWrapper({
  nodeRender,
  children,
  nodeType,
  compact,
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

  // 系统节点（开始/结束等 deleteDisable/copyDisable）不提供删除/复制入口，
  // 光隐藏按钮不够：守卫在 BaseNode 的 onDelete/onCopy 里兜底
  const nodeMeta = node.getNodeMeta() as {
    deleteDisable?: boolean;
    copyDisable?: boolean;
  };
  const showCopy = !nodeMeta.copyDisable;
  const showDelete = !nodeMeta.deleteDisable;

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
      <div
        ref={nodeRef}
        className={`mc-node${selected ? ' selected' : ''}${compact ? ' is-compact' : ''}`}
        style={{
          borderLeftColor:
            NODE_KIND_META[nodeType as WorkflowNodeTypeValue]?.color,
        }}
        data-node-id={String(node.id)}
        data-node-type={nodeType}
        data-node-selected={String(selected)}
        data-run-status={runStatusName}
        data-note-color={
          nodeType === 'note'
            ? String(nodeRender.form?.values?.color ?? 'yellow')
            : undefined
        }
        draggable
        onDragStart={(e) => startDrag(e)}
        onClick={(e) => {
          selectNode(e);
          // 单击即开右侧面板（Dify 同款）。内联表单控件上的点击除外——
          // start/end/condition 等保留内联编辑，点输入框不能弹面板。
          const target = e.target as HTMLElement;
          const inFormControl = target.closest(
            'input, textarea, select, button, .ant-select, .ant-checkbox-wrapper, .mc-var-menu',
          );
          if (!inFormControl) onOpenDetail();
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onOpenDetail();
        }}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        {children}
        {runStatusName && nodeType !== 'note' && (
          <span
            className={`mc-run-badge run-${runStatusName}`}
            aria-hidden="true"
          >
            {runStatusName === 'running' ? (
              <LoadingOutlined spin />
            ) : runStatusName === 'success' ? (
              <CheckCircleFilled />
            ) : runStatusName === 'failed' ? (
              <CloseCircleFilled />
            ) : (
              <MinusCircleFilled />
            )}
          </span>
        )}
      </div>
      {!readonly && (
        <div
          className={`mc-node-toolbar${selected ? ' visible' : ''}`}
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
          {showCopy && (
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
          )}
          {nodeType === 'note' && (
            <Tooltip title="便签颜色">
              <span className="mc-note-colors">
                {NOTE_COLORS.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    className={`mc-note-dot dot-${c.key}`}
                    aria-label={`便签颜色 ${c.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      nodeRender.form?.setValueIn('color', c.key);
                    }}
                  />
                ))}
              </span>
            </Tooltip>
          )}
          {showDelete && (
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
          )}
        </div>
      )}
      {portsRender}
    </>
  );
}
