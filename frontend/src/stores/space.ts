import { create } from 'zustand';
import type { Space } from '@/service/types';

interface SpaceState {
  currentSpace: Space | null;
  setCurrentSpace: (space: Space) => void;
}

export const useSpaceStore = create<SpaceState>((set) => ({
  currentSpace: null,
  setCurrentSpace: (space) => set({ currentSpace: space }),
}));
