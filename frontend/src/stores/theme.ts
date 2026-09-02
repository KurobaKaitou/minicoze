import { create } from 'zustand';

export type ThemeMode = 'light' | 'dark';

interface ThemeState {
  mode: ThemeMode;
  toggle: () => void;
}

function apply(mode: ThemeMode) {
  // 双通道：algorithm 管 antd 组件；html[data-theme] 管 global.css 的 --mc-* token
  if (mode === 'dark') document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: 'light',
  toggle: () => {
    const next: ThemeMode = get().mode === 'light' ? 'dark' : 'light';
    apply(next);
    set({ mode: next });
  },
}));
