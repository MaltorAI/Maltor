import type { DomainErrorEnvelope } from "@maltor/contract";
import { DrizzleQueryError } from "drizzle-orm";

interface SqliteLikeError {
  code?: unknown;
  errcode?: unknown;
  errstr?: unknown;
  message?: unknown;
  cause?: unknown;
}

const extractSqliteCode = (err: unknown): { code: string; message: string } => {
  let current: unknown = err;

  if (current instanceof DrizzleQueryError && current.cause !== undefined) {
    current = current.cause;
  }

  if (typeof current === "object" && current !== null) {
    const rec = current as SqliteLikeError;
    const message =
      typeof rec.message === "string" ? rec.message : "Unexpected SQLite error";

    if (typeof rec.errstr === "string" && rec.errstr.length > 0) {
      return { code: rec.errstr.toUpperCase(), message };
    }
    if (typeof rec.code === "string" && rec.code.length > 0) {
      return { code: rec.code.toUpperCase(), message };
    }
    if (typeof rec.errcode === "number") {
      return { code: String(rec.errcode), message };
    }
    return { code: "", message };
  }

  return {
    code: "",
    message: err instanceof Error ? err.message : String(err),
  };
};

export const mapSqliteError = (err: unknown): DomainErrorEnvelope => {
  const { code, message } = extractSqliteCode(err);
  const upperMsg = message.toUpperCase();

  if (
    code.startsWith("SQLITE_CONSTRAINT") ||
    upperMsg.includes("SQLITE_CONSTRAINT") ||
    upperMsg.includes("UNIQUE CONSTRAINT FAILED") ||
    upperMsg.includes("FOREIGN KEY CONSTRAINT FAILED") ||
    upperMsg.includes("PRIMARY KEY")
  ) {
    return {
      code: "CONFLICT",
      message: "Database constraint violation",
      retryable: false,
      details: { sqliteCode: code || "SQLITE_CONSTRAINT" },
    };
  }

  if (
    code.startsWith("SQLITE_BUSY") ||
    code.startsWith("SQLITE_LOCKED") ||
    upperMsg.includes("SQLITE_BUSY") ||
    upperMsg.includes("SQLITE_LOCKED") ||
    upperMsg.includes("DATABASE IS LOCKED") ||
    upperMsg.includes("DATABASE IS BUSY")
  ) {
    return {
      code: "DAEMON_UNAVAILABLE",
      message: "Database is temporarily busy",
      retryable: true,
      details: { sqliteCode: code || "SQLITE_BUSY" },
    };
  }

  return {
    code: "INTERNAL_ERROR",
    message: "Internal database error",
    retryable: false,
    details: code ? { sqliteCode: code } : undefined,
  };
};
