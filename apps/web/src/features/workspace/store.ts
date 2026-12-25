import { create } from "zustand";

export interface WorkspaceLayoutState {
  readonly sidebarOpen: boolean;
  readonly inspectOpen: boolean;
  readonly terminalOpen: boolean;
  readonly swapped: boolean;
  readonly mobileInspectOpen: boolean;
  readonly setSidebarOpen: (open: boolean) => void;
  readonly toggleSidebarOpen: () => void;
  readonly toggleInspect: () => void;
  readonly setInspectOpen: (open: boolean) => void;
  readonly toggleTerminal: () => void;
  readonly setTerminalOpen: (open: boolean) => void;
  readonly toggleSwapped: () => void;
  readonly setMobileInspectOpen: (open: boolean) => void;
}

/** Spatial pane visibility and primary/inspect swap state for the 4-pane workspace shell. */
export const useWorkspaceLayoutStore = create<WorkspaceLayoutState>((set) => ({
  sidebarOpen: true,
  inspectOpen: false,
  terminalOpen: false,
  swapped: false,
  mobileInspectOpen: false,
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
  setMobileInspectOpen: (open) => {
    set({ mobileInspectOpen: open });
  },
}));
