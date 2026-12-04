import { create } from 'zustand';

/**
 * 试运行结果 → 画布高亮（nodeId → NODE_RUN_STATUS 值）。
 * 值直接用 service/workflow.ts 的 0-3 枚举，BaseNode 只按区间上色。
 * 写入时机：试运行拿到 execution detail 后 setAll；关闭抽屉 / 重跑前 clear。
 */
interface RunStatusState {
  statuses: Record<string, number>;
  setAll: (statuses: Record<string, number>) => void;
  clear: () => void;
}

export const useRunStatusStore = create<RunStatusState>((set) => ({
  statuses: {},
  setAll: (statuses) => set({ statuses }),
  clear: () => set({ statuses: {} }),
}));
