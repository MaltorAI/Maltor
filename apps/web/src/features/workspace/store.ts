import { create } from "zustand";

export interface WorkspaceLayoutState {
  readonly sidebarOpen: boolean;
  readonly inspectOpen: boolean;
  readonly terminalOpen: boolean;
  readonly swapped: boolean;
  readonly setSidebarOpen: (open: boolean) => void;
  readonly toggleSidebarOpen: () => void;
  readonly toggleInspect: () => void;
  readonly setInspectOpen: (open: boolean) => void;
  readonly toggleTerminal: () => void;
  readonly setTerminalOpen: (open: boolean) => void;
  readonly toggleSwapped: () => void;
}

const getInitialSidebarOpen = (): boolean => {
  if (
    globalThis.window === undefined ||
    typeof globalThis.window.matchMedia !== "function"
  ) {
    return true;
  }
  return !globalThis.window.matchMedia("(max-width: 1023px)").matches;
};

/** Spatial pane visibility and primary/inspect swap state for the 4-pane workspace shell. */
export const useWorkspaceLayoutStore = create<WorkspaceLayoutState>((set) => ({
  sidebarOpen: getInitialSidebarOpen(),
  inspectOpen: false,
  terminalOpen: false,
  swapped: false,
  setSidebarOpen: (open) => {
    set({ sidebarOpen: open });
  },
  toggleSidebarOpen: () => {
    set((prev) => ({ sidebarOpen: !prev.sidebarOpen }));
  },
  toggleInspect: () => {
    set((prev) => ({ inspectOpen: !prev.inspectOpen }));
  },
  setInspectOpen: (open) => {
    set({ inspectOpen: open });
  },
  toggleTerminal: () => {
    set((prev) => ({ terminalOpen: !prev.terminalOpen }));
  },
  setTerminalOpen: (open) => {
    set({ terminalOpen: open });
  },
  toggleSwapped: () => {
    set((prev) => ({ swapped: !prev.swapped }));
  },
}));
