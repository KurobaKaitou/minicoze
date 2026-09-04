import { useMemo } from 'react';
import { createFreeLinesPlugin } from '@flowgram.ai/free-lines-plugin';
import { createFreeSnapPlugin } from '@flowgram.ai/free-snap-plugin';
import { createFreeHistoryPlugin } from '@flowgram.ai/free-history-plugin';
import { createMinimapPlugin } from '@flowgram.ai/minimap-plugin';
import {
  type FreeLayoutProps,
  type WorkflowNodeEntity,
  type WorkflowNodeRegistry,
} from '@flowgram.ai/free-layout-editor';
import { BaseNode } from './base-node';
import { defaultFormMeta, nodeRegistries } from './nodes';
import type { WorkflowGraphJSON } from '@/service/types';
import { debounce } from '@/utils/debounce';

/**
 * 构造 FlowGram 自由布局编辑器 props。
 * 参照官方 demo-free-layout，按学习版需要裁剪。
 */
export function useEditorProps(
  initialData: WorkflowGraphJSON,
  onSave: (graph: WorkflowGraphJSON) => void,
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
      ],
    }),
    [initialData, onSave],
  );
}
