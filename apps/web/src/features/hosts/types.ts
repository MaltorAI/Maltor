import type {
  PtyOutputPayload,
  ThreadEvent,
  WsApprovalUpdatedPayload,
} from "@maltor/contract";

export type {
  CancelTimer,
  ConnectionClock,
  HostLiveState,
  HostProfile,
  ResyncReason,
  WebSocketEventMapLike,
  WebSocketLike,
} from "@maltor/contract/hosts";

export type PtyOutputListener = (payload: PtyOutputPayload) => void;
export type ThreadEventListener = (event: ThreadEvent) => void;
export type ApprovalUpdatedListener = (
  payload: WsApprovalUpdatedPayload
) => void;
