import type { DomainErrorEnvelope } from "@maltor/contract";

export interface OriginHostPolicyOptions {
  host: string;
  port: number;
  extraAllowedHosts?: readonly string[];
  extraAllowedOrigins?: readonly string[];
}

export type OriginHostValidationResult =
  | { ok: true; normalizedOrigin?: string }
  | { ok: false; error: DomainErrorEnvelope };

export interface OriginHostPolicy {
  updateBoundAddress: (host: string, port: number) => void;
  getAllowedHosts: () => readonly string[];
  getAllowedOrigins: () => readonly string[];
  validateHost: (
    hostHeader: string | null | undefined
  ) => OriginHostValidationResult;
  validateOrigin: (
    originHeader: string | null | undefined
  ) => OriginHostValidationResult;
  validateRequest: (
    hostHeader: string | null | undefined,
    originHeader: string | null | undefined
  ) => OriginHostValidationResult;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

const formatHostWithPort = (host: string, port: number): string => {
  const normalized = host.trim().toLowerCase();
  const bracketed =
    normalized.includes(":") && !normalized.startsWith("[")
      ? `[${normalized}]`
      : normalized;
  return `${bracketed}:${port}`;
};

const normalizeAllowedOrigin = (origin: string): string => {
  const trimmed = origin.trim();
  if (trimmed === "*" || trimmed.includes("*")) {
    throw new Error("Wildcard origins are forbidden in OriginHostPolicy");
  }
  const parsed = new URL(trimmed);
  const isAllowedProtocol =
    parsed.protocol === "http:" ||
    parsed.protocol === "https:" ||
    (parsed.protocol === "app:" && parsed.host.toLowerCase() === "maltor");
  if (!isAllowedProtocol || parsed.host.length === 0) {
    throw new Error(`Unsupported origin protocol: ${parsed.protocol}`);
  }
  return `${parsed.protocol}//${parsed.host}`.toLowerCase();
};

const forbiddenOriginError = (
  message: string,
  details?: Record<string, unknown>
): OriginHostValidationResult => ({
  ok: false,
  error:
    details === undefined
      ? {
          code: "FORBIDDEN_ORIGIN",
          message,
          retryable: false,
        }
      : {
          code: "FORBIDDEN_ORIGIN",
          message,
          retryable: false,
          details,
        },
});

export const createOriginHostPolicy = (
  options: OriginHostPolicyOptions
): OriginHostPolicy => {
  const extraHosts = (options.extraAllowedHosts ?? []).map((item) =>
    item.trim().toLowerCase()
  );
  const extraOrigins = (options.extraAllowedOrigins ?? []).map(
    normalizeAllowedOrigin
  );

  let allowedHosts = new Set<string>();
  let allowedOrigins = new Set<string>();

  const rebuild = (host: string, port: number): void => {
    const nextHosts = new Set<string>(extraHosts);
    const nextOrigins = new Set<string>(extraOrigins);

    if (port > 0) {
      const normalizedHost = host.trim().toLowerCase();
      if (LOOPBACK_HOSTS.has(normalizedHost)) {
        for (const alias of ["127.0.0.1", "localhost", "[::1]"]) {
          const hostPort = `${alias}:${port}`;
          nextHosts.add(hostPort);
          nextOrigins.add(`http://${hostPort}`);
          nextOrigins.add(`https://${hostPort}`);
        }
      } else {
        const hostPort = formatHostWithPort(normalizedHost, port);
        nextHosts.add(hostPort);
        nextOrigins.add(`http://${hostPort}`);
        nextOrigins.add(`https://${hostPort}`);
      }
    }

    allowedHosts = nextHosts;
    allowedOrigins = nextOrigins;
  };

  rebuild(options.host, options.port);

  const validateHost = (
    hostHeader: string | null | undefined
  ): OriginHostValidationResult => {
    if (hostHeader === undefined || hostHeader === null) {
      return forbiddenOriginError("Missing Host header");
    }
    const normalized = hostHeader.trim().toLowerCase();
    if (normalized.length === 0 || !allowedHosts.has(normalized)) {
      return forbiddenOriginError("Disallowed Host header", {
        host: normalized,
      });
    }
    return { ok: true };
  };

  const validateOrigin = (
    originHeader: string | null | undefined
  ): OriginHostValidationResult => {
    if (
      originHeader === undefined ||
      originHeader === null ||
      originHeader.trim().length === 0
    ) {
      return { ok: true };
    }
    const trimmed = originHeader.trim();
    if (trimmed.toLowerCase() === "null") {
      return forbiddenOriginError("Opaque null Origin header is forbidden");
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return forbiddenOriginError("Malformed Origin header");
    }
    const normalizedOrigin = `${parsed.protocol}//${parsed.host}`.toLowerCase();
    if (!allowedOrigins.has(normalizedOrigin)) {
      return forbiddenOriginError("Disallowed Origin header", {
        origin: normalizedOrigin,
      });
    }
    return { ok: true, normalizedOrigin };
  };

  return {
    updateBoundAddress: rebuild,
    getAllowedHosts: () => [...allowedHosts],
    getAllowedOrigins: () => [...allowedOrigins],
    validateHost,
    validateOrigin,
    validateRequest: (hostHeader, originHeader) => {
      const hostCheck = validateHost(hostHeader);
      if (!hostCheck.ok) {
        return hostCheck;
      }
      return validateOrigin(originHeader);
    },
  };
};
