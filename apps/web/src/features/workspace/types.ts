import type {
  Contract,
  HostId,
  PtyOutputPayload,
  ThreadEvent,
  WsApprovalUpdatedPayload,
} from "@maltor/contract";
import type { AssistantTurnData } from "@maltor/ui/blocks/chat/assistant-turn";
import type { ContractRouterClient } from "@orpc/contract";

/**
 * Injected host transport boundary supplied by `pages/` so `features/workspace`
 * stays decoupled from `features/hosts` (`outtrue/no-cross-surface-imports`).
 */
export interface WorkspaceHostTransport {
  readonly hostId: HostId;
  readonly hostLabel: string;
  readonly hostBaseUrl: string;
  readonly isConnected: boolean;
  readonly rpc: ContractRouterClient<Contract>;
  readonly onThreadEvent: (
    listener: (event: ThreadEvent) => void
  ) => () => void;
  readonly onApprovalUpdated: (
    listener: (payload: WsApprovalUpdatedPayload) => void
  ) => () => void;
  readonly onPtyOutput: (
    listener: (payload: PtyOutputPayload) => void
  ) => () => void;
}

/** Extracted before/after file snapshot displayed inside the lazy `DiffView` inspect pane. */
export interface ProjectedDiffFile {
  readonly id: string;
  readonly name: string;
  readonly oldContents: string;
  readonly newContents: string;
}

/** Normalized chronological item rendered inside the workspace `MessageScroller`. */
export type ProjectedConversationItem =
  | {
      readonly kind: "user";
      readonly id: string;
      readonly content: string;
      readonly createdAt: string;
    }
  | {
      readonly kind: "assistant";
      readonly id: string;
      readonly turn: AssistantTurnData;
    };
