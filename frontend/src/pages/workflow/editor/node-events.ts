/**
 * 节点 ↔ React 层的轻量事件桥。
 * FlowGram 的画布节点是独立 React root 渲染，外部 React Context 穿不进去，
 * 因此用模块级单例回调（index.tsx 挂载 Drawer 时注册）。
 */
import type { NodeFormProps } from '@flowgram.ai/free-layout-editor';

export const nodePanelBus: {
  openDetail:
    | ((
        nodeId: string,
        form: NodeFormProps<Record<string, unknown>> | undefined,
        nodeType: string,
      ) => void)
    | null;
} = {
  openDetail: null,
};
