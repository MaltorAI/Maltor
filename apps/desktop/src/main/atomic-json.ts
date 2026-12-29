import fs from "node:fs";
import path from "node:path";

export type ReadBoundedJsonResult =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly reason: "missing" }
  | { readonly ok: false; readonly reason: "oversized" | "invalid-file" }
  | { readonly ok: false; readonly reason: "corrupt"; readonly error: unknown };

const hasErrorCode = (error: unknown, code: string): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === code;

const readFdBounded = (fd: number, maxBytes: number): Buffer | null => {
  const buffer = Buffer.alloc(maxBytes + 1);
  let totalRead = 0;
  while (totalRead < buffer.byteLength) {
    const bytesRead = fs.readSync(
      fd,
      buffer,
      totalRead,
      buffer.byteLength - totalRead,
      totalRead
    );
    if (bytesRead === 0) {
      break;
    }
    totalRead += bytesRead;
  }
  if (totalRead > maxBytes) {
    return null;
  }
  return buffer.subarray(0, totalRead);
};

/**
 * Synchronously reads and parses a bounded regular JSON file, rejecting symlinks
 * and non-regular files via `lstatSync` plus `O_NOFOLLOW` when supported by the OS.
 */
export const readBoundedJsonFile = (
  filePath: string,
  maxBytes: number
): ReadBoundedJsonResult => {
  let lstats: fs.Stats;
  try {
    lstats = fs.lstatSync(filePath);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return { ok: false, reason: "missing" };
    }
    return { ok: false, reason: "corrupt", error };
  }

  if (lstats.isSymbolicLink() || !lstats.isFile()) {
    return { ok: false, reason: "invalid-file" };
  }
  if (lstats.size > maxBytes) {
    return { ok: false, reason: "oversized" };
  }

  const noFollowFlag =
    typeof fs.constants.O_NOFOLLOW === "number" ? fs.constants.O_NOFOLLOW : 0;
  // Combine POSIX open(2) flags (O_RDONLY | O_NOFOLLOW) to prevent TOCTOU symlink following.
  // oxlint-disable-next-line no-bitwise
  const openFlags = fs.constants.O_RDONLY | noFollowFlag;

  let fd: number;
  try {
    fd = fs.openSync(filePath, openFlags);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return { ok: false, reason: "missing" };
    }
    if (hasErrorCode(error, "ELOOP")) {
      return { ok: false, reason: "invalid-file" };
    }
    return { ok: false, reason: "corrupt", error };
  }

  try {
    const stats = fs.fstatSync(fd);
    if (!stats.isFile()) {
      return { ok: false, reason: "invalid-file" };
    }
    if (stats.size > maxBytes) {
      return { ok: false, reason: "oversized" };
    }
    const slice = readFdBounded(fd, maxBytes);
    if (slice === null) {
      return { ok: false, reason: "oversized" };
    }
    const data: unknown = JSON.parse(slice.toString("utf-8"));
    return { ok: true, data };
  } catch (error) {
    return { ok: false, reason: "corrupt", error };
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // Ignore close errors so the primary read outcome is preserved.
    }
  }
};

/**
 * Atomically writes JSON payload to `filePath` via a sibling temp file with
 * `0o700` parent directory and `0o600` file permissions.
 */
export const writeAtomicJsonFile = (
  filePath: string,
  payload: unknown,
  maxBytes?: number
): void => {
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  if (
    maxBytes !== undefined &&
    Buffer.byteLength(serialized, "utf-8") > maxBytes
  ) {
    throw new RangeError(
      `Refusing to write JSON payload exceeding ${maxBytes} bytes to ${path.basename(filePath)}`
    );
  }

  const dirPath = path.dirname(filePath);
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
    fs.writeFileSync(tempPath, serialized, { mode: 0o600 });
    if (process.platform !== "win32") {
      fs.chmodSync(tempPath, 0o600);
    }
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // Ignore cleanup errors for temp write failure.
    }
    throw error;
  }
};
