export type { AgentSpawnSpecResolver } from "./compose/acp";
export type { DaemonHandle, DaemonOptions } from "./compose/daemon";
export { startDaemon } from "./compose/daemon";
export type { ApprovalGate } from "./features/approvals/index";
export type { ProjectService } from "./features/projects/index";
export type {
  AgentSessionLease,
  AgentSessionProvider,
  AgentSessionProviderContext,
  NewThreadEvent,
  RunCoordinator,
} from "./features/runs/index";
export { toContractAgentEvent } from "./features/runs/index";
export type { ThreadService } from "./features/threads/index";
export {
  createDomainError,
  httpStatusForErrorCode,
  toOrpcError,
} from "./transport/errors";
export type { CreateHttpHostOptions, HttpHost } from "./transport/http";
export { createHttpHost, resolveLazyWebBundle } from "./transport/http";
export type { CreateWsHubOptions, WsHub } from "./transport/ws";
export { createWsHub } from "./transport/ws";
export type {
  AgentCapabilities,
  AgentConnection,
  AgentDriver,
  AgentEventListener,
  AgentMcpServerConfig,
  AgentPermissionOption,
  AgentPermissionRequest,
  AgentSession,
  AgentSpawnSpec,
  AgentTurnHandle,
  CanonicalAgentEvent,
  CreateAgentSessionOptions,
  PermissionDecision,
  PermissionRequestHandler,
} from "@maltor/agents";
export type { CreateAcpV1DriverOptions } from "@maltor/agents";
export { createAcpV1Driver } from "@maltor/agents";
export type {
  OriginHostPolicy,
  OriginHostPolicyOptions,
  OriginHostValidationResult,
} from "./infrastructure/auth/origin-host";
export { createOriginHostPolicy } from "./infrastructure/auth/origin-host";
export type { TokenStore } from "./infrastructure/auth/token";
export {
  createTokenStore,
  extractBearerToken,
  generateSessionToken,
  hashToken,
} from "./infrastructure/auth/token";
export type { ManagedSpawnOptions } from "@maltor/process";
export {
  killProcessTree,
  ProcessRegistry,
  spawnManagedProcess,
} from "@maltor/process";
export type {
  PtyCreateOptions,
  PtyDataEvent,
  PtyExitEvent,
  PtyPoolOptions,
  PtySessionInfo,
} from "./infrastructure/pty/pool";
export { PtyPool } from "./infrastructure/pty/pool";
export type {
  AppendThreadEventInput,
  IdempotentTurnPair,
  SqliteApprovalRepository,
  SqliteClient,
  SqliteEventRepository,
  SqliteProjectRepository,
  SqliteThreadRepository,
  SqliteTurnRepository,
  SystemMetaRepository,
} from "./infrastructure/sqlite/client";
export {
  backupDatabase,
  createApprovalRepository,
  createEventRepository,
  createProjectRepository,
  createSystemMetaRepository,
  createThreadRepository,
  createTurnRepository,
  openSqliteDatabase,
  SqliteDomainError,
} from "./infrastructure/sqlite/client";
export { mapSqliteError } from "./infrastructure/sqlite/errors";
export type {
  RunMigrationsOptions,
  RunMigrationsResult,
} from "./infrastructure/sqlite/migrate";
export {
  hasPendingMigrations,
  resolveMigrationsFolder,
  runMigrationsWithBackup,
} from "./infrastructure/sqlite/migrate";
export {
  approvals,
  events,
  projects,
  systemMeta,
  threads,
  turns,
} from "./infrastructure/sqlite/schema";
export type { LogContext } from "./infrastructure/telemetry/context";
export {
  getLogContext,
  runWithLogContext,
} from "./infrastructure/telemetry/context";
export type {
  CreateLoggerOptions,
  DaemonLogMode,
  ManagedLogger,
} from "./infrastructure/telemetry/logger";
export { createLogger } from "./infrastructure/telemetry/logger";
export type {
  DaemonConfigInput,
  DaemonEnvMode,
  DaemonLogLevel,
  ResolvedDaemonConfig,
  RuntimeMetadata,
  WebServeOption,
} from "./runtime/env";
export {
  getRuntimeMetadataPath,
  removeOwnedRuntimeMetadata,
  resolveDaemonConfig,
  resolveProdAppDataDir,
  writeRuntimeMetadata,
} from "./runtime/env";
export type {
  LifecycleController,
  ReconciliationHook,
  ShutdownSteps,
} from "./runtime/lifecycle";
export {
  createLifecycleController,
  runStartupReconciliation,
} from "./runtime/lifecycle";
export type { DaemonLockHandle, DaemonLockPayload } from "./runtime/lock";
export {
  acquireDaemonLock,
  DaemonLockError,
  getDaemonLockPath,
} from "./runtime/lock";
