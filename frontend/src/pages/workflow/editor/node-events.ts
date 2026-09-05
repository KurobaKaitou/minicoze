/**
 * 节点 ↔ React 层的轻量事件桥。
 * FlowGram 的画布节点是独立 React root 渲染，外部 React Context 穿不进去，
 * 因此用模块级单例回调（index.tsx 挂载 Drawer 时注册）。
 */
import type { NodeFormProps } from '@flowgram.ai/free-layout-editor';

type NodeForm = NodeFormProps<Record<string, unknown>> | undefined;

export interface NodePanelBus {
  /** 由 NodePanelProvider 注册：打开节点详细配置 Drawer */
  openDetail:
    | ((
        nodeId: string,
        form: NodeForm,
        nodeType: string,
      ) => void)
    | null;
  /**
   * 每个画布节点在挂载时登记自己的「打开详情」闭包（它才持有 form 句柄），
   * 供右键菜单等画布外部入口按 nodeId 唤起详情面板。
   */
  detailOpeners: Map<string, () => void>;
}

export const nodePanelBus: NodePanelBus = {
  openDetail: null,
  detailOpeners: new Map(),
};

/** 按节点 id 唤起详细配置面板（节点未渲染时静默失败） */
export function openNodeDetail(nodeId: string): boolean {
  const opener = nodePanelBus.detailOpeners.get(nodeId);
  if (!opener) return false;
  opener();
  return true;
}
