import { AsyncLocalStorage } from "node:async_hooks";

export interface LogContext {
  requestId?: string;
  daemonInstanceId?: string;
  channel?: string;
  runId?: string;
}

const logContextStorage = new AsyncLocalStorage<LogContext>();

export const getLogContext = (): LogContext =>
  logContextStorage.getStore() ?? {};

export const runWithLogContext = <T>(partial: LogContext, fn: () => T): T => {
  const current = logContextStorage.getStore();
  const merged: LogContext = current
    ? { ...current, ...partial }
    : { ...partial };
  return logContextStorage.run(merged, fn);
};
