import { z } from "zod";

export const ERROR_CODES = [
  "UNAUTHORIZED",
  "FORBIDDEN_ORIGIN",
  "INVALID_INPUT",
  "NOT_FOUND",
  "CONFLICT",
  "IDEMPOTENCY_CONFLICT",
  "DAEMON_UNAVAILABLE",
  "REPLAY_TOO_OLD",
  "INSTANCE_MISMATCH",
  "INTERNAL_ERROR",
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const DomainErrorEnvelopeSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string().min(1),
  retryable: z.boolean(),
  details: z.record(z.string(), z.unknown()).optional(),
});

export type DomainErrorEnvelope = z.infer<typeof DomainErrorEnvelopeSchema>;

/**
 * Typed domain error carrying a wire-safe `DomainErrorEnvelope` across package
 * and vertical-slice boundaries without coupling callers to HTTP/oRPC transport.
 */
export class DomainError extends Error {
  readonly envelope: DomainErrorEnvelope;

  constructor(envelope: DomainErrorEnvelope, cause?: unknown) {
    super(envelope.message, cause === undefined ? undefined : { cause });
    this.name = "DomainError";
    this.envelope = envelope;
  }
}
