import type { WsClientFrame, WsServerControlFrame } from "@maltor/contract";
import { WsClientFrameSchema } from "@maltor/contract";

import type { WebSocketEventMapLike, WebSocketLike } from "@/connection/types";

type ListenerMap = {
  [K in keyof WebSocketEventMapLike]: Set<
    (event: WebSocketEventMapLike[K]) => void
  >;
};

export class FakeWebSocket implements WebSocketLike {
  readonly url: string;
  readyState = 0;
  closed = false;
  closeCount = 0;
  readonly sentRaw: string[] = [];
  readonly sentFrames: WsClientFrame[] = [];

  private readonly listeners: ListenerMap = {
    open: new Set(),
    message: new Set(),
    error: new Set(),
    close: new Set(),
  };

  constructor(url: string) {
    this.url = url;
  }

  addEventListener<K extends keyof WebSocketEventMapLike>(
    type: K,
    listener: (event: WebSocketEventMapLike[K]) => void
  ): void {
    this.listeners[type].add(listener);
  }

  removeEventListener<K extends keyof WebSocketEventMapLike>(
    type: K,
    listener: (event: WebSocketEventMapLike[K]) => void
  ): void {
    this.listeners[type].delete(listener);
  }

  open(): void {
    if (this.closed) {
      return;
    }
    this.readyState = 1;
    for (const listener of this.listeners.open) {
      listener({});
    }
  }

  send(data: string): void {
    this.sentRaw.push(data);
    const parsed = WsClientFrameSchema.parse(JSON.parse(data));
    this.sentFrames.push(parsed);
  }

  emitServerFrame(frame: WsServerControlFrame): void {
    if (this.closed) {
      return;
    }
    const payload = { data: JSON.stringify(frame) };
    for (const listener of this.listeners.message) {
      listener(payload);
    }
  }

  simulateServerClose(code = 1006, reason = "abnormal"): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.readyState = 3;
    this.closeCount += 1;
    for (const listener of this.listeners.close) {
      listener({ code, reason });
    }
  }

  close(code = 1000, reason = "client-close"): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.readyState = 3;
    this.closeCount += 1;
    for (const listener of this.listeners.close) {
      listener({ code, reason });
    }
  }
}
