import type { z } from "zod";

import type { DomainErrorEnvelope, ErrorCode } from "../errors";
import {
  approvalsListPending,
  approvalsResolve,
  projectsCreate,
  projectsDelete,
  projectsGet,
  projectsList,
  projectsUpdate,
  systemEcho,
  systemHealth,
  systemInfo,
  threadsCreate,
  threadsGet,
  threadsInterrupt,
  threadsList,
  threadsListEvents,
  threadsSendMessage,
} from "../generated";
import type { Auth } from "../generated/client";
import { createClient } from "../generated/client";
import type {
  ApprovalListPendingQuery,
  ApprovalResolveInput,
  ProjectCreateInput,
  ProjectUpdateInput,
  ThreadCreateInput,
  ThreadListEventsQuery,
  ThreadListQuery,
  ThreadSendMessageInput,
} from "../generated/types.gen";
import {
  zApprovalListPendingQuery,
  zApprovalResolveInput,
  zApprovalsListPendingResponse,
  zApprovalsResolveResponse,
  zDomainErrorEnvelope,
  zProjectCreateInput,
  zProjectsCreateResponse,
  zProjectsDeleteResponse,
  zProjectsGetResponse,
  zProjectsListResponse,
  zProjectsUpdateResponse,
  zProjectUpdateInput,
  zSystemEchoInput,
  zSystemEchoResponse,
  zSystemHealthResponse,
  zSystemInfoResponse,
  zThreadCreateInput,
  zThreadListEventsQuery,
  zThreadListQuery,
  zThreadsCreateResponse,
  zThreadSendMessageInput,
  zThreadsGetResponse,
  zThreadsInterruptResponse,
  zThreadsListEventsResponse,
  zThreadsListResponse,
  zThreadsSendMessageResponse,
} from "../generated/zod.gen";
import type { ApprovalId, IdempotencyKey, ProjectId, ThreadId } from "../ids";
import { IdempotencyKeySchema } from "../ids";
import type { FetchFn } from "./types";

export type { SystemInfoOutput as HostSystemInfoOutput } from "../generated/types.gen";

const BEARER_SECURITY: readonly Auth[] = [{ type: "http", scheme: "bearer" }];

let fallbackKeySequence = 0;

interface GlobalCryptoLike {
  randomUUID?: () => string;
  getRandomValues?: (array: Uint8Array) => Uint8Array;
}

const formatUuidV4FromBytes = (bytes: Uint8Array): string => {
  const versionByte = ((bytes[6] ?? 0) % 16) + 0x40;
  const variantByte = ((bytes[8] ?? 0) % 64) + 0x80;
  bytes[6] = versionByte;
  bytes[8] = variantByte;
  const hex = [...bytes]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};

/**
 * Generates a client-side `IdempotencyKey` using Web Crypto UUIDv4 when available,
 * falling back to CSPRNG random bytes for React Native / constrained JS runtimes.
 */
export const createIdempotencyKey = (): IdempotencyKey => {
  const cryptoHost = (globalThis as { crypto?: GlobalCryptoLike }).crypto;
  if (typeof cryptoHost?.randomUUID === "function") {
    return IdempotencyKeySchema.parse(`idem-${cryptoHost.randomUUID()}`);
  }
  if (typeof cryptoHost?.getRandomValues === "function") {
    const bytes = cryptoHost.getRandomValues(new Uint8Array(16));
    return IdempotencyKeySchema.parse(`idem-${formatUuidV4FromBytes(bytes)}`);
  }
  fallbackKeySequence += 1;
  const suffix = `${Date.now().toString(36)}-${fallbackKeySequence.toString(36)}-${Math.floor(
    Math.random() * 1_000_000_000
  ).toString(36)}`;
  return IdempotencyKeySchema.parse(`idem-${suffix}`);
};

/** Normalizes and validates an HTTP(S) daemon base URL without trailing slashes. */
export const normalizeHttpBaseUrl = (baseUrl: string): string => {
  const trimmed = baseUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch (error) {
    throw new Error(`Invalid host base URL: "${baseUrl}"`, { cause: error });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(
      `Host base URL must use http:// or https:// protocol: "${baseUrl}"`
    );
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/u, "");
  return `${parsed.origin}${normalizedPath}`;
};

export class ContractClientError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly envelope: DomainErrorEnvelope;

  constructor(status: number, envelope: DomainErrorEnvelope, cause?: unknown) {
    super(envelope.message, cause === undefined ? undefined : { cause });
    this.name = "ContractClientError";
    this.code = envelope.code;
    this.status = status;
    this.retryable = envelope.retryable;
    this.envelope = envelope;
  }
}

export interface CreateHostApiClientOptions {
  baseUrl: string | (() => string);
  token: string | (() => string);
  fetch?: FetchFn;
  headers?: Record<string, string>;
  generateIdempotencyKey?: () => IdempotencyKey;
}

export interface HostApiClient {
  readonly baseUrl: string;
  readonly system: {
    health: () => Promise<z.infer<typeof zSystemHealthResponse>>;
    info: () => Promise<z.infer<typeof zSystemInfoResponse>>;
    echo: (input: {
      message: string;
      idempotencyKey?: IdempotencyKey;
    }) => Promise<z.infer<typeof zSystemEchoResponse>>;
  };
  readonly projects: {
    list: () => Promise<z.infer<typeof zProjectsListResponse>>;
    create: (
      input: ProjectCreateInput
    ) => Promise<z.infer<typeof zProjectsCreateResponse>>;
    get: (
      projectId: ProjectId
    ) => Promise<z.infer<typeof zProjectsGetResponse>>;
    update: (
      projectId: ProjectId,
      input: ProjectUpdateInput
    ) => Promise<z.infer<typeof zProjectsUpdateResponse>>;
    delete: (
      projectId: ProjectId
    ) => Promise<z.infer<typeof zProjectsDeleteResponse>>;
  };
  readonly threads: {
    list: (
      query?: ThreadListQuery
    ) => Promise<z.infer<typeof zThreadsListResponse>>;
    create: (
      input: ThreadCreateInput
    ) => Promise<z.infer<typeof zThreadsCreateResponse>>;
    get: (threadId: ThreadId) => Promise<z.infer<typeof zThreadsGetResponse>>;
    sendMessage: (
      threadId: ThreadId,
      input: Omit<ThreadSendMessageInput, "idempotencyKey"> & {
        idempotencyKey?: IdempotencyKey;
      }
    ) => Promise<z.infer<typeof zThreadsSendMessageResponse>>;
    interrupt: (
      threadId: ThreadId
    ) => Promise<z.infer<typeof zThreadsInterruptResponse>>;
    /** Lists thread events after SQLite global `ThreadEvent.seq` (do NOT pass WS `lastSeqByChannel`). */
    listEvents: (
      threadId: ThreadId,
      query?: ThreadListEventsQuery
    ) => Promise<z.infer<typeof zThreadsListEventsResponse>>;
  };
  readonly approvals: {
    listPending: (
      query?: ApprovalListPendingQuery
    ) => Promise<z.infer<typeof zApprovalsListPendingResponse>>;
    resolve: (
      approvalId: ApprovalId,
      input: ApprovalResolveInput
    ) => Promise<z.infer<typeof zApprovalsResolveResponse>>;
  };
}

const fallbackErrorCodeForStatus = (status: number): ErrorCode => {
  switch (status) {
    case 0:
    case 503: {
      return "DAEMON_UNAVAILABLE";
    }
    case 400: {
      return "INVALID_INPUT";
    }
    case 401: {
      return "UNAUTHORIZED";
    }
    case 403: {
      return "FORBIDDEN_ORIGIN";
    }
    case 404: {
      return "NOT_FOUND";
    }
    case 409: {
      return "CONFLICT";
    }
    default: {
      return "INTERNAL_ERROR";
    }
  }
};

const extractErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }
  return fallback;
};

const buildClientError = (
  operation: string,
  status: number,
  rawError: unknown
): ContractClientError => {
  const parsed = zDomainErrorEnvelope.safeParse(rawError);
  if (parsed.success) {
    return new ContractClientError(status, parsed.data);
  }
  const code = fallbackErrorCodeForStatus(status);
  const message = extractErrorMessage(
    rawError,
    status === 0
      ? `Network request failed for ${operation}`
      : `Request ${operation} failed with HTTP ${status}`
  );
  return new ContractClientError(
    status,
    {
      code,
      message,
      retryable: status === 0 || status >= 500,
    },
    rawError
  );
};

interface SdkFieldsResult<TData, TError> {
  data?: TData;
  error?: TError;
  response?: { readonly status: number; readonly ok: boolean };
}

const unwrapValidatedResponse = <TSchema extends z.ZodType>(
  operation: string,
  schema: TSchema,
  result: SdkFieldsResult<unknown, unknown>
): z.infer<TSchema> => {
  const status = result.response?.status ?? 0;
  if (result.error !== undefined || result.response?.ok === false) {
    throw buildClientError(operation, status, result.error);
  }
  const parsed = schema.safeParse(result.data);
  if (!parsed.success) {
    throw new ContractClientError(
      status,
      {
        code: "INTERNAL_ERROR",
        message: `Response failed contract validation for ${operation}: ${parsed.error.message}`,
        retryable: false,
      },
      parsed.error
    );
  }
  return parsed.data;
};

const validateInput = <TInput>(
  operation: string,
  schema: z.ZodType,
  input: TInput
): TInput => {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ContractClientError(
      400,
      {
        code: "INVALID_INPUT",
        message: `Request failed contract validation for ${operation}`,
        retryable: false,
      },
      parsed.error
    );
  }
  return input;
};

/**
 * Creates a typed OpenAPI v1 host client backed by `@maltor/contract`'s generated fetch SDK,
 * Zod v4 runtime validation, dynamic Bearer auth, and automatic `IdempotencyKey` injection.
 */
export const createHostApiClient = (
  options: CreateHostApiClientOptions
): HostApiClient => {
  const baseUrlSource = options.baseUrl;
  const resolveBaseUrl = (): string =>
    normalizeHttpBaseUrl(
      typeof baseUrlSource === "function" ? baseUrlSource() : baseUrlSource
    );
  let activeBaseUrl = resolveBaseUrl();
  const tokenSource = options.token;
  const resolveToken =
    typeof tokenSource === "function" ? tokenSource : (): string => tokenSource;
  const nextIdempotencyKey =
    options.generateIdempotencyKey ?? createIdempotencyKey;

  const client = createClient({
    baseUrl: activeBaseUrl,
    auth: () => {
      const token = resolveToken().trim();
      return token.length > 0 ? token : undefined;
    },
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.headers === undefined ? {} : { headers: options.headers }),
  });

  const auth = { client, security: BEARER_SECURITY };

  const invoke = async <TSchema extends z.ZodType>(
    operation: string,
    schema: TSchema,
    request: (cfg: typeof auth) => Promise<SdkFieldsResult<unknown, unknown>>
  ): Promise<z.infer<TSchema>> => {
    const nextBaseUrl = resolveBaseUrl();
    if (nextBaseUrl !== activeBaseUrl) {
      activeBaseUrl = nextBaseUrl;
      client.setConfig({ baseUrl: activeBaseUrl });
    }
    return unwrapValidatedResponse(operation, schema, await request(auth));
  };

  return {
    get baseUrl() {
      return resolveBaseUrl();
    },
    system: {
      health: async () =>
        await invoke(
          "system.health",
          zSystemHealthResponse,
          async () => await systemHealth({ client })
        ),
      info: async () =>
        await invoke("system.info", zSystemInfoResponse, systemInfo),
      echo: async (input) => {
        const body = validateInput("system.echo", zSystemEchoInput, {
          idempotencyKey: input.idempotencyKey ?? nextIdempotencyKey(),
          message: input.message,
        });
        return await invoke(
          "system.echo",
          zSystemEchoResponse,
          async (cfg) => await systemEcho({ ...cfg, body })
        );
      },
    },
    projects: {
      list: async () =>
        await invoke("projects.list", zProjectsListResponse, projectsList),
      create: async (input) => {
        const body = validateInput(
          "projects.create",
          zProjectCreateInput,
          input
        );
        return await invoke(
          "projects.create",
          zProjectsCreateResponse,
          async (cfg) => await projectsCreate({ ...cfg, body })
        );
      },
      get: async (projectId) =>
        await invoke(
          "projects.get",
          zProjectsGetResponse,
          async (cfg) =>
            await projectsGet({ ...cfg, path: { project_id: projectId } })
        ),
      update: async (projectId, input) => {
        const body = validateInput(
          "projects.update",
          zProjectUpdateInput,
          input
        );
        return await invoke(
          "projects.update",
          zProjectsUpdateResponse,
          async (cfg) =>
            await projectsUpdate({
              ...cfg,
              path: { project_id: projectId },
              body,
            })
        );
      },
      delete: async (projectId) =>
        await invoke(
          "projects.delete",
          zProjectsDeleteResponse,
          async (cfg) =>
            await projectsDelete({ ...cfg, path: { project_id: projectId } })
        ),
    },
    threads: {
      list: async (query) => {
        const validatedQuery =
          query === undefined
            ? undefined
            : validateInput("threads.list", zThreadListQuery, query);
        return await invoke(
          "threads.list",
          zThreadsListResponse,
          async (cfg) =>
            await threadsList({
              ...cfg,
              ...(validatedQuery?.projectId === undefined ||
              validatedQuery.projectId === null
                ? {}
                : { query: { projectId: validatedQuery.projectId } }),
            })
        );
      },
      create: async (input) => {
        const body = validateInput("threads.create", zThreadCreateInput, input);
        return await invoke(
          "threads.create",
          zThreadsCreateResponse,
          async (cfg) => await threadsCreate({ ...cfg, body })
        );
      },
      get: async (threadId) =>
        await invoke(
          "threads.get",
          zThreadsGetResponse,
          async (cfg) =>
            await threadsGet({ ...cfg, path: { thread_id: threadId } })
        ),
      sendMessage: async (threadId, input) => {
        const body = validateInput(
          "threads.sendMessage",
          zThreadSendMessageInput,
          {
            idempotencyKey: input.idempotencyKey ?? nextIdempotencyKey(),
            content: input.content,
          }
        );
        return await invoke(
          "threads.sendMessage",
          zThreadsSendMessageResponse,
          async (cfg) =>
            await threadsSendMessage({
              ...cfg,
              path: { thread_id: threadId },
              body,
            })
        );
      },
      interrupt: async (threadId) =>
        await invoke(
          "threads.interrupt",
          zThreadsInterruptResponse,
          async (cfg) =>
            await threadsInterrupt({ ...cfg, path: { thread_id: threadId } })
        ),
      listEvents: async (threadId, query) => {
        const validatedQuery =
          query === undefined
            ? undefined
            : validateInput(
                "threads.listEvents",
                zThreadListEventsQuery,
                query
              );
        const queryParams = {
          ...(validatedQuery?.lastSeq === undefined ||
          validatedQuery.lastSeq === null
            ? {}
            : { lastSeq: validatedQuery.lastSeq }),
          ...(validatedQuery?.limit === undefined ||
          validatedQuery.limit === null
            ? {}
            : { limit: validatedQuery.limit }),
        };
        return await invoke(
          "threads.listEvents",
          zThreadsListEventsResponse,
          async (cfg) =>
            await threadsListEvents({
              ...cfg,
              path: { thread_id: threadId },
              ...(Object.keys(queryParams).length > 0
                ? { query: queryParams }
                : {}),
            })
        );
      },
    },
    approvals: {
      listPending: async (query) => {
        const validatedQuery =
          query === undefined
            ? undefined
            : validateInput(
                "approvals.listPending",
                zApprovalListPendingQuery,
                query
              );
        return await invoke(
          "approvals.listPending",
          zApprovalsListPendingResponse,
          async (cfg) =>
            await approvalsListPending({
              ...cfg,
              ...(validatedQuery?.threadId === undefined ||
              validatedQuery.threadId === null
                ? {}
                : { query: { threadId: validatedQuery.threadId } }),
            })
        );
      },
      resolve: async (approvalId, input) => {
        const body = validateInput(
          "approvals.resolve",
          zApprovalResolveInput,
          input
        );
        return await invoke(
          "approvals.resolve",
          zApprovalsResolveResponse,
          async (cfg) =>
            await approvalsResolve({
              ...cfg,
              path: { approval_id: approvalId },
              body,
            })
        );
      },
    },
  };
};
