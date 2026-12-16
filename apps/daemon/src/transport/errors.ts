import type { DomainErrorEnvelope, ErrorCode } from "@maltor/contract";
import { ORPCError } from "@orpc/server";

const HTTP_STATUS_BY_ERROR_CODE: Record<ErrorCode, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN_ORIGIN: 403,
  INVALID_INPUT: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  DAEMON_UNAVAILABLE: 503,
  REPLAY_TOO_OLD: 409,
  INSTANCE_MISMATCH: 409,
  INTERNAL_ERROR: 500,
};

export const httpStatusForErrorCode = (code: ErrorCode): number =>
  HTTP_STATUS_BY_ERROR_CODE[code];

export const createDomainError = (
  code: ErrorCode,
  message: string,
  options?: { retryable?: boolean; details?: Record<string, unknown> }
): DomainErrorEnvelope => ({
  code,
  message,
  retryable: options?.retryable ?? code === "DAEMON_UNAVAILABLE",
  ...(options?.details === undefined ? {} : { details: options.details }),
});

export const toOrpcError = (
  envelope: DomainErrorEnvelope
): ORPCError<
  ErrorCode,
  { retryable: boolean; details?: Record<string, unknown> }
> =>
  new ORPCError(envelope.code, {
    status: httpStatusForErrorCode(envelope.code),
    message: envelope.message,
    data: {
      retryable: envelope.retryable,
      ...(envelope.details === undefined ? {} : { details: envelope.details }),
    },
  });
