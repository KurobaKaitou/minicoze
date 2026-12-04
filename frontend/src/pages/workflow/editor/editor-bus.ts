import { create } from 'zustand';

/**
 * 编辑器画布 ↔ 外层 React 的能力桥（模式同 nodePanelBus）：
 * FlowGram 的 hooks（useUndoRedo / useClientContext）只在 Provider 内可用，
 * header（Provider 外）需要触发画布能力时经此桥转发。
 *
 * - undo/redo：CanvasToolbar 注册句柄 + canUndo/canRedo 状态进 zustand 供 header 响应式渲染
 * - locateNode：检查清单/试运行时间线的「定位节点」（选中 + 画布居中）
 */

interface EditorUiState {
  canUndo: boolean;
  canRedo: boolean;
  /** 节点配置面板是否打开（minimap 让位的 class 依据） */
  nodePanelOpen: boolean;
  /** 预览面板是否打开（节点面板 Drawer 偏移的 class 依据；Drawer 挂 body portal，只能状态驱动） */
  testRunOpen: boolean;
  setUndoRedo: (canUndo: boolean, canRedo: boolean) => void;
  setNodePanelOpen: (open: boolean) => void;
  setTestRunOpen: (open: boolean) => void;
}

export const useEditorUiStore = create<EditorUiState>((set) => ({
  canUndo: false,
  canRedo: false,
  nodePanelOpen: false,
  testRunOpen: false,
  setUndoRedo: (canUndo, canRedo) => set({ canUndo, canRedo }),
  setNodePanelOpen: (open) => set({ nodePanelOpen: open }),
  setTestRunOpen: (open) => set({ testRunOpen: open }),
}));

interface EditorBusHandlers {
  undo?: () => void;
  redo?: () => void;
  locateNode?: (nodeId: string) => void;
  /** 发布前取实时画布（Provider 外拿不到 ctx.document） */
  getCurrentGraph?: () => unknown;
  /** 发布前确保草稿已保存（乐观锁重试一次），返回 commit_id */
  ensureSaved?: () => Promise<string>;
}

const handlers: EditorBusHandlers = {};

export const editorBus = {
  register(next: EditorBusHandlers) {
    Object.assign(handlers, next);
  },
  unregister() {
    delete handlers.undo;
    delete handlers.redo;
    delete handlers.locateNode;
    delete handlers.getCurrentGraph;
    delete handlers.ensureSaved;
  },
  undo() {
    handlers.undo?.();
  },
  redo() {
    handlers.redo?.();
  },
  getCurrentGraph(): unknown {
    return handlers.getCurrentGraph?.() ?? null;
  },
  async ensureSaved(): Promise<string> {
    if (!handlers.ensureSaved) throw new Error('编辑器尚未就绪');
    return await handlers.ensureSaved();
  },
  /** 定位失败（节点不存在/已被删除）返回 false，调用方可给提示 */
  locateNode(nodeId: string): boolean {
    if (!handlers.locateNode) return false;
    handlers.locateNode(nodeId);
    return true;
  },
};
