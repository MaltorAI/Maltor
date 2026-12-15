import crypto from "node:crypto";

export const hashToken = (token: string): string =>
  crypto.createHash("sha256").update(token, "utf-8").digest("hex");

export const generateSessionToken = (): string =>
  crypto.randomBytes(32).toString("hex");

export const extractBearerToken = (
  authorizationHeader: string | null | undefined
): string | null => {
  if (
    authorizationHeader === undefined ||
    authorizationHeader === null ||
    authorizationHeader.length === 0
  ) {
    return null;
  }
  const trimmed = authorizationHeader.trim();
  const spaceIndex = trimmed.indexOf(" ");
  if (spaceIndex <= 0) {
    return null;
  }
  const scheme = trimmed.slice(0, spaceIndex).toLowerCase();
  if (scheme !== "bearer") {
    return null;
  }
  const token = trimmed.slice(spaceIndex + 1).trim();
  return token.length > 0 ? token : null;
};

export interface TokenStore {
  verify: (candidate: string | null | undefined) => boolean;
  add: (token: string) => string;
  addHash: (tokenHash: string) => void;
  revoke: (token: string) => boolean;
  revokeHash: (tokenHash: string) => boolean;
  size: () => number;
}

export const createTokenStore = (
  initialTokens: readonly string[] = []
): TokenStore => {
  const hashes = new Set<string>();
  for (const token of initialTokens) {
    if (token.length > 0) {
      hashes.add(hashToken(token));
    }
  }

  return {
    verify: (candidate: string | null | undefined): boolean => {
      if (
        candidate === undefined ||
        candidate === null ||
        candidate.length === 0 ||
        hashes.size === 0
      ) {
        return false;
      }
      const candidateBuf = Buffer.from(hashToken(candidate), "utf-8");
      let matched = false;
      for (const storedHash of hashes) {
        const storedBuf = Buffer.from(storedHash, "utf-8");
        if (
          storedBuf.length === candidateBuf.length &&
          crypto.timingSafeEqual(storedBuf, candidateBuf)
        ) {
          matched = true;
        }
      }
      return matched;
    },
    add: (token: string): string => {
      const digest = hashToken(token);
      hashes.add(digest);
      return digest;
    },
    addHash: (tokenHash: string): void => {
      hashes.add(tokenHash);
    },
    revoke: (token: string): boolean => hashes.delete(hashToken(token)),
    revokeHash: (tokenHash: string): boolean => hashes.delete(tokenHash),
    size: (): number => hashes.size,
  };
};
