import { useMemo } from 'react';
import { createFreeLinesPlugin } from '@flowgram.ai/free-lines-plugin';
import { createFreeSnapPlugin } from '@flowgram.ai/free-snap-plugin';
import { createFreeHistoryPlugin } from '@flowgram.ai/free-history-plugin';
import { createMinimapPlugin } from '@flowgram.ai/minimap-plugin';
import { createFreeNodePanelPlugin } from '@flowgram.ai/free-node-panel-plugin';
import {
  type FreeLayoutProps,
  type WorkflowNodeEntity,
  type WorkflowNodeRegistry,
} from '@flowgram.ai/free-layout-editor';
import { BaseNode } from './base-node';
import { defaultFormMeta, nodeRegistries } from './nodes';
import { NodeAddPanel } from './node-add-panel';
import type { WorkflowGraphJSON } from '@/service/types';
import { debounce } from '@/utils/debounce';

/** React 层注入的桥接回调（onDragLineEnd 回调没有 ctx，需由 Provider 内组件填充） */
export interface EditorBridge {
  /** 拖线松手未连到目标时：唤起「添加节点」面板并自动连线 */
  onDragLineEnd: (params: {
    mousePos: { x: number; y: number };
    fromPort?: unknown;
  }) => Promise<void>;
}

/**
 * 构造 FlowGram 自由布局编辑器 props。
 * 参照官方 demo-free-layout，按学习版需要裁剪。
 */
export function useEditorProps(
  initialData: WorkflowGraphJSON,
  onSave: (graph: WorkflowGraphJSON) => void,
  bridgeRef: { current: EditorBridge | null },
): FreeLayoutProps {
  return useMemo<FreeLayoutProps>(
    () => ({
      background: true,
      playground: {
        preventGlobalGesture: true,
      },
      readonly: false,
      initialData,
      nodeRegistries: nodeRegistries as FreeLayoutProps['nodeRegistries'],
      getNodeDefaultRegistry(type) {
        return {
          type,
          meta: { defaultExpanded: true },
          formMeta: defaultFormMeta,
        } as unknown as WorkflowNodeRegistry;
      },
      materials: {
        components: {},
        renderDefaultNode: BaseNode as unknown as (props: {
          node: WorkflowNodeEntity;
        }) => React.ReactNode,
      },
      nodeEngine: { enable: true },
      history: {
        enable: true,
        enableChangeNode: true,
      },
      onContentChange: debounce(
        (ctx: { document: { disposed: boolean; toJSON: () => unknown } }) => {
          if (ctx.document.disposed) return;
          onSave(ctx.document.toJSON() as WorkflowGraphJSON);
        },
        600,
      ),

      onAllLayersRendered(ctx) {
        ctx.tools.fitView(false);
      },
      /**
       * 从节点输出锚点拖出连线、松手未连接目标时：
       * 唤起「添加节点」面板，选中后由 NodePanelService 创建节点并自动连线。
       */
      onDragLineEnd: async (_ctx, params) => {
        await bridgeRef.current?.onDragLineEnd({
          mousePos: params.mousePos,
          fromPort: params.fromPort,
        });
      },
      lineColor: {
        hidden: 'transparent',
        default: '#5147e5',
        hovered: '#7b73f2',
        selected: '#5147e5',
        drawing: '#7b73f2',
        error: '#ff4d4f',
        flowing: '#5147e5',
      },
      plugins: () => [
        createFreeLinesPlugin({}),
        createFreeSnapPlugin({}),
        createFreeHistoryPlugin({}),
        createMinimapPlugin({}),
        createFreeNodePanelPlugin({ renderer: NodeAddPanel }),
      ],
    }),
    [initialData, onSave, bridgeRef],
  );
}
