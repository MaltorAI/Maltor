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
  ApprovalResolveInput,
  ProjectCreateInput,
  ProjectUpdateInput,
  SystemInfoOutput as GeneratedSystemInfoOutput,
  ThreadCreateInput,
} from "../generated/types.gen";
import {
  zApprovalsListPendingResponse,
  zApprovalsResolveResponse,
  zDomainErrorEnvelope,
  zProjectsCreateResponse,
  zProjectsDeleteResponse,
  zProjectsGetResponse,
  zProjectsListResponse,
  zProjectsUpdateResponse,
  zSystemEchoResponse,
  zSystemHealthResponse,
  zSystemInfoResponse,
  zThreadsCreateResponse,
  zThreadsGetResponse,
  zThreadsInterruptResponse,
  zThreadsListEventsResponse,
  zThreadsListResponse,
  zThreadsSendMessageResponse,
} from "../generated/zod.gen";
import type {
  ApprovalId,
  DaemonInstanceId,
  IdempotencyKey,
  ProjectId,
  ThreadId,
} from "../ids";
import { DaemonInstanceIdSchema, IdempotencyKeySchema } from "../ids";
import type { SystemEchoOutput } from "../rpc/system";
import type { FetchFn } from "./types";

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

export interface HostSystemInfoOutput extends Omit<
  GeneratedSystemInfoOutput,
  "daemonInstanceId"
> {
  daemonInstanceId: DaemonInstanceId;
}

export type HostSystemHealthOutput = z.infer<typeof zSystemHealthResponse>;
export type HostProjectListOutput = z.infer<typeof zProjectsListResponse>;
export type HostProjectOutput = z.infer<typeof zProjectsGetResponse>;
export type HostProjectDeleteOutput = z.infer<typeof zProjectsDeleteResponse>;
export type HostThreadListOutput = z.infer<typeof zThreadsListResponse>;
export type HostThreadOutput = z.infer<typeof zThreadsCreateResponse>;
export type HostThreadGetOutput = z.infer<typeof zThreadsGetResponse>;
export type HostThreadSendMessageOutput = z.infer<
  typeof zThreadsSendMessageResponse
>;
export type HostThreadInterruptOutput = z.infer<
  typeof zThreadsInterruptResponse
>;
export type HostThreadListEventsOutput = z.infer<
  typeof zThreadsListEventsResponse
>;
export type HostApprovalListPendingOutput = z.infer<
  typeof zApprovalsListPendingResponse
>;
export type HostApprovalOutput = z.infer<typeof zApprovalsResolveResponse>;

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
  baseUrl: string;
  token: string | (() => string);
  fetch?: FetchFn;
  headers?: Record<string, string>;
  generateIdempotencyKey?: () => IdempotencyKey;
}

export interface HostApiClient {
  readonly baseUrl: string;
  readonly system: {
    health: () => Promise<HostSystemHealthOutput>;
    info: () => Promise<HostSystemInfoOutput>;
    echo: (input: {
      message: string;
      idempotencyKey?: IdempotencyKey;
    }) => Promise<SystemEchoOutput>;
  };
  readonly projects: {
    list: () => Promise<HostProjectListOutput>;
    create: (input: ProjectCreateInput) => Promise<HostProjectOutput>;
    get: (projectId: ProjectId | string) => Promise<HostProjectOutput>;
    update: (
      projectId: ProjectId | string,
      input: ProjectUpdateInput
    ) => Promise<HostProjectOutput>;
    delete: (projectId: ProjectId | string) => Promise<HostProjectDeleteOutput>;
  };
  readonly threads: {
    list: (query?: {
      projectId?: ProjectId | string;
    }) => Promise<HostThreadListOutput>;
    create: (input: ThreadCreateInput) => Promise<HostThreadOutput>;
    get: (threadId: ThreadId | string) => Promise<HostThreadGetOutput>;
    sendMessage: (
      threadId: ThreadId | string,
      input: { content: string; idempotencyKey?: IdempotencyKey }
    ) => Promise<HostThreadSendMessageOutput>;
    interrupt: (
      threadId: ThreadId | string
    ) => Promise<HostThreadInterruptOutput>;
    listEvents: (
      threadId: ThreadId | string,
      query?: { lastSeq?: number; limit?: number }
    ) => Promise<HostThreadListEventsOutput>;
  };
  readonly approvals: {
    listPending: (query?: {
      threadId?: ThreadId | string;
    }) => Promise<HostApprovalListPendingOutput>;
    resolve: (
      approvalId: ApprovalId | string,
      input: ApprovalResolveInput
    ) => Promise<HostApprovalOutput>;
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

/** Normalizes a generated Zod domain error envelope by omitting nullish details. */
export const normalizeDomainError = (
  raw: z.infer<typeof zDomainErrorEnvelope>
): DomainErrorEnvelope => ({
  code: raw.code,
  message: raw.message,
  retryable: raw.retryable,
  ...(raw.details === null || raw.details === undefined
    ? {}
    : { details: raw.details }),
});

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
    return new ContractClientError(status, normalizeDomainError(parsed.data));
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

const callValidated = async <TSchema extends z.ZodType>(
  operation: string,
  schema: TSchema,
  request: Promise<SdkFieldsResult<unknown, unknown>>
): Promise<z.infer<TSchema>> =>
  unwrapValidatedResponse(operation, schema, await request);

/**
 * Creates a typed OpenAPI v1 host client backed by `@maltor/contract`'s generated fetch SDK,
 * Zod v4 runtime validation, dynamic Bearer auth, and automatic `IdempotencyKey` injection.
 */
export const createHostApiClient = (
  options: CreateHostApiClientOptions
): HostApiClient => {
  const baseUrl = normalizeHttpBaseUrl(options.baseUrl);
  const tokenSource = options.token;
  const resolveToken =
    typeof tokenSource === "function" ? tokenSource : (): string => tokenSource;
  const nextIdempotencyKey =
    options.generateIdempotencyKey ?? createIdempotencyKey;

  const client = createClient({
    baseUrl,
    auth: () => {
      const token = resolveToken().trim();
      return token.length > 0 ? token : undefined;
    },
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.headers === undefined ? {} : { headers: options.headers }),
  });

  const auth = { client, security: BEARER_SECURITY };

  return {
    baseUrl,
    system: {
      health: async () =>
        await callValidated(
          "system.health",
          zSystemHealthResponse,
          systemHealth({ client })
        ),
      info: async () => {
        const parsed = await callValidated(
          "system.info",
          zSystemInfoResponse,
          systemInfo(auth)
        );
        return {
          ...parsed,
          daemonInstanceId: DaemonInstanceIdSchema.parse(
            parsed.daemonInstanceId
          ),
        };
      },
      echo: async (input) => {
        const parsed = await callValidated(
          "system.echo",
          zSystemEchoResponse,
          systemEcho({
            ...auth,
            body: {
              idempotencyKey: input.idempotencyKey ?? nextIdempotencyKey(),
              message: input.message,
            },
          })
        );
        return {
          idempotencyKey: IdempotencyKeySchema.parse(parsed.idempotencyKey),
          message: parsed.message,
          echoedAt: parsed.echoedAt,
          daemonInstanceId: DaemonInstanceIdSchema.parse(
            parsed.daemonInstanceId
          ),
        };
      },
    },
    projects: {
      list: async () =>
        await callValidated(
          "projects.list",
          zProjectsListResponse,
          projectsList(auth)
        ),
      create: async (input) =>
        await callValidated(
          "projects.create",
          zProjectsCreateResponse,
          projectsCreate({ ...auth, body: input })
        ),
      get: async (projectId) =>
        await callValidated(
          "projects.get",
          zProjectsGetResponse,
          projectsGet({ ...auth, path: { project_id: projectId } })
        ),
      update: async (projectId, input) =>
        await callValidated(
          "projects.update",
          zProjectsUpdateResponse,
          projectsUpdate({
            ...auth,
            path: { project_id: projectId },
            body: input,
          })
        ),
      delete: async (projectId) =>
        await callValidated(
          "projects.delete",
          zProjectsDeleteResponse,
          projectsDelete({ ...auth, path: { project_id: projectId } })
        ),
    },
    threads: {
      list: async (query) =>
        await callValidated(
          "threads.list",
          zThreadsListResponse,
          threadsList({
            ...auth,
            ...(query?.projectId === undefined
              ? {}
              : { query: { projectId: query.projectId } }),
          })
        ),
      create: async (input) =>
        await callValidated(
          "threads.create",
          zThreadsCreateResponse,
          threadsCreate({ ...auth, body: input })
        ),
      get: async (threadId) =>
        await callValidated(
          "threads.get",
          zThreadsGetResponse,
          threadsGet({ ...auth, path: { thread_id: threadId } })
        ),
      sendMessage: async (threadId, input) =>
        await callValidated(
          "threads.sendMessage",
          zThreadsSendMessageResponse,
          threadsSendMessage({
            ...auth,
            path: { thread_id: threadId },
            body: {
              idempotencyKey: input.idempotencyKey ?? nextIdempotencyKey(),
              content: input.content,
            },
          })
        ),
      interrupt: async (threadId) =>
        await callValidated(
          "threads.interrupt",
          zThreadsInterruptResponse,
          threadsInterrupt({ ...auth, path: { thread_id: threadId } })
        ),
      listEvents: async (threadId, query) => {
        const queryParams = {
          ...(query?.lastSeq === undefined ? {} : { lastSeq: query.lastSeq }),
          ...(query?.limit === undefined ? {} : { limit: query.limit }),
        };
        return await callValidated(
          "threads.listEvents",
          zThreadsListEventsResponse,
          threadsListEvents({
            ...auth,
            path: { thread_id: threadId },
            ...(Object.keys(queryParams).length > 0
              ? { query: queryParams }
              : {}),
          })
        );
      },
    },
    approvals: {
      listPending: async (query) =>
        await callValidated(
          "approvals.listPending",
          zApprovalsListPendingResponse,
          approvalsListPending({
            ...auth,
            ...(query?.threadId === undefined
              ? {}
              : { query: { threadId: query.threadId } }),
          })
        ),
      resolve: async (approvalId, input) =>
        await callValidated(
          "approvals.resolve",
          zApprovalsResolveResponse,
          approvalsResolve({
            ...auth,
            path: { approval_id: approvalId },
            body: input,
          })
        ),
    },
  };
};
