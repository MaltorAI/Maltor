import { execFile } from "node:child_process";
import type { ExecFileException } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { app } from "electron";
import type { AppUpdater, UpdateCheckResult } from "electron-updater";

import type { DesktopLogger } from "./logger";
import {
  hasAuthorityAtSign,
  hasControlCharacters,
  redactSensitiveText,
  sanitizeExternalUrl,
} from "./security";

export const DEFAULT_UPDATER_ENDPOINTS: readonly string[] = [
  "https://releases.maltorai.com",
  "https://github.com/MaltorAI/Maltor/releases/latest/download",
];

export interface UpdaterStatus {
  state:
    | "idle"
    | "checking"
    | "available"
    | "downloading"
    | "downloaded"
    | "unsupported-unsigned"
    | "error";
  version?: string;
  downloadUrl?: string;
  message?: string;
}

export interface DesktopUpdater {
  checkForUpdates: (options?: {
    interactive?: boolean;
  }) => Promise<UpdaterStatus>;
  requestInstallAndRestart: () => Promise<boolean>;
  getStatus: () => UpdaterStatus;
}

export interface DesktopUpdaterOptions {
  isPackaged: boolean;
  platform: NodeJS.Platform;
  arch?: string;
  isCodeSigned?: boolean;
  probeCodeSigned?: () => Promise<boolean>;
  env?: NodeJS.ProcessEnv;
  hasBlockingWork: () => boolean;
  beforeQuitAndInstall: () => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  showDialog: (options: {
    type: "info" | "warning" | "error" | "question";
    title: string;
    message: string;
    detail?: string;
    buttons: string[];
    defaultId?: number;
    cancelId?: number;
  }) => Promise<number>;
  fetchImpl?: typeof fetch;
  logger?: DesktopLogger;
}

const MAX_ENDPOINT_LENGTH = 2048;
const MAX_UNIQUE_ENDPOINTS = 8;
const MAX_MANIFEST_BYTES = 262_144;
const MAX_MANIFEST_REDIRECT_HOPS = 5;
const MANIFEST_FETCH_TIMEOUT_MS = 10_000;
const CODESIGN_PROBE_TIMEOUT_MS = 3000;
const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);
const HTTPS_AUTHORITY_PREFIX_PATTERN = /^https:\/\/(?<authority>[^/\\?#]+)/iu;
const YAML_VERSION_PATTERN = /^version:\s*(?<version>.+)$/u;
const YAML_PATH_PATTERN = /^path:\s*(?<path>.+)$/u;
const YAML_FILES_HEADER_PATTERN = /^files:\s*$/u;
const YAML_FILE_URL_PATTERN = /^(?:-\s+)?url:\s*(?<url>.+)$/u;
const URL_PERCENT_OR_RAW_SEGMENT_PATTERN =
  /(?<pct>%[0-9a-fA-F]{2})|(?<raw>[^%]+|%)/gu;
const CODESIGN_ADHOC_PATTERN = /^\s*Signature\s*=\s*adhoc\b/imu;
const CODESIGN_TEAM_ID_PATTERN = /^\s*TeamIdentifier\s*=\s*(?<teamId>.+)$/imu;

const hasNonWhitespaceControlChars = (input: string): boolean => {
  for (let index = 0; index < input.length; index += 1) {
    const code = input.codePointAt(index);
    if (
      code !== undefined &&
      ((code <= 0x1f && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
        code === 0x7f)
    ) {
      return true;
    }
  }
  return false;
};

const validateSingleEndpoint = (raw: string): string => {
  if (hasControlCharacters(raw)) {
    throw new Error("Updater endpoint must not contain control characters");
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("Updater endpoint must not be empty");
  }
  if (trimmed.length > MAX_ENDPOINT_LENGTH) {
    throw new Error(
      `Updater endpoint exceeds maximum length of ${MAX_ENDPOINT_LENGTH} characters`
    );
  }
  if (!HTTPS_AUTHORITY_PREFIX_PATTERN.test(trimmed)) {
    throw new Error(
      `Updater endpoint must use https:// with a valid host: ${trimmed}`
    );
  }
  if (hasAuthorityAtSign(trimmed)) {
    throw new Error(
      "Updater endpoint must not contain embedded credentials (@)"
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid updater endpoint URL: ${trimmed}`);
  }

  if (parsed.protocol !== "https:") {
    throw new Error(`Updater endpoint must use https:// protocol: ${trimmed}`);
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new Error("Updater endpoint must not contain embedded credentials");
  }
  if (parsed.hostname.length === 0) {
    throw new Error(`Updater endpoint is missing a hostname: ${trimmed}`);
  }

  return trimmed.replace(/\/+$/u, "");
};

export const resolveUpdaterEndpoints = (
  rawEnv?: string | null,
  defaults: readonly string[] = DEFAULT_UPDATER_ENDPOINTS
): string[] => {
  const hasOverride =
    rawEnv !== undefined && rawEnv !== null && rawEnv.trim().length > 0;

  let rawList: readonly string[];
  if (hasOverride) {
    if (hasNonWhitespaceControlChars(rawEnv)) {
      throw new Error(
        "MALTOR_UPDATER_ENDPOINTS must not contain control characters"
      );
    }
    rawList = rawEnv
      .split(/[\s,]+/u)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (rawList.length === 0) {
      throw new Error(
        "MALTOR_UPDATER_ENDPOINTS did not contain any valid HTTPS endpoints"
      );
    }
  } else {
    rawList = defaults;
  }

  const seen = new Set<string>();
  const unique: string[] = [];

  for (const entry of rawList) {
    const normalized = validateSingleEndpoint(entry);
    if (!seen.has(normalized)) {
      seen.add(normalized);
      unique.push(normalized);
    }
  }

  if (unique.length === 0) {
    throw new Error("At least one valid HTTPS updater endpoint is required");
  }
  if (unique.length > MAX_UNIQUE_ENDPOINTS) {
    throw new Error(
      `Too many updater endpoints (${unique.length}); maximum allowed is ${MAX_UNIQUE_ENDPOINTS}`
    );
  }

  return unique;
};

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const parseSemver = (raw: string): ParsedSemver | null => {
  const [cleaned] = raw.trim().replace(/^v/iu, "").split("+");
  if (cleaned === undefined || cleaned.length === 0) {
    return null;
  }
  const [corePart, ...preParts] = cleaned.split("-");
  if (corePart === undefined) {
    return null;
  }
  const segments = corePart.split(".");
  if (segments.length !== 3) {
    return null;
  }
  const major = Number(segments[0]);
  const minor = Number(segments[1]);
  const patch = Number(segments[2]);
  if (
    !Number.isInteger(major) ||
    !Number.isInteger(minor) ||
    !Number.isInteger(patch) ||
    major < 0 ||
    minor < 0 ||
    patch < 0
  ) {
    return null;
  }
  const prereleaseStr = preParts.join("-");
  const prerelease = prereleaseStr.length > 0 ? prereleaseStr.split(".") : [];
  return { major, minor, patch, prerelease };
};

const comparePrereleaseIdentifier = (left: string, right: string): number => {
  const leftNum = /^\d+$/u.test(left) ? Number(left) : null;
  const rightNum = /^\d+$/u.test(right) ? Number(right) : null;
  if (leftNum !== null && rightNum !== null) {
    return leftNum - rightNum;
  }
  if (leftNum !== null) {
    return -1;
  }
  if (rightNum !== null) {
    return 1;
  }
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
};

const comparePrereleaseList = (
  aPre: readonly string[],
  bPre: readonly string[]
): number => {
  if (aPre.length === 0 && bPre.length === 0) {
    return 0;
  }
  if (aPre.length === 0) {
    return 1;
  }
  if (bPre.length === 0) {
    return -1;
  }
  const maxLen = Math.max(aPre.length, bPre.length);
  for (let index = 0; index < maxLen; index += 1) {
    const left = aPre[index];
    const right = bPre[index];
    if (left === undefined) {
      return -1;
    }
    if (right === undefined) {
      return 1;
    }
    const diff = comparePrereleaseIdentifier(left, right);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
};

const compareSemver = (aRaw: string, bRaw: string): number => {
  const a = parseSemver(aRaw);
  const b = parseSemver(bRaw);
  if (a === null || b === null) {
    return 0;
  }
  if (a.major !== b.major) {
    return a.major - b.major;
  }
  if (a.minor !== b.minor) {
    return a.minor - b.minor;
  }
  if (a.patch !== b.patch) {
    return a.patch - b.patch;
  }
  return comparePrereleaseList(a.prerelease, b.prerelease);
};

const stripYamlScalarQuotes = (value: string): string => {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
};

const isSafeYamlAssetPath = (candidate: string): boolean =>
  candidate.length > 0 &&
  !hasControlCharacters(candidate) &&
  !candidate.includes("..") &&
  !candidate.includes("\\") &&
  !candidate.startsWith("/") &&
  !candidate.includes("://");

const isArm64Entry = (entry: string): boolean =>
  entry.toLowerCase().includes("arm64");

const selectMacAssetForArch = (
  fileUrls: readonly string[],
  arch: string
): string | undefined => {
  if (arch.toLowerCase() === "arm64") {
    return fileUrls.find(isArm64Entry) ?? fileUrls[0];
  }
  // Never serve an arm64-only asset to a non-arm64 (e.g. Intel x64) Mac.
  const nonArm64 = fileUrls.filter((entry) => !isArm64Entry(entry));
  const normalizedArch = arch.toLowerCase();
  return (
    nonArm64.find((entry) => entry.toLowerCase().includes(normalizedArch)) ??
    nonArm64[0]
  );
};

const parseYamlVersionLine = (line: string): string | undefined => {
  const rawVersion = YAML_VERSION_PATTERN.exec(line)?.groups?.version;
  if (rawVersion === undefined) {
    return undefined;
  }
  const candidate = stripYamlScalarQuotes(rawVersion);
  return !hasControlCharacters(candidate) && parseSemver(candidate) !== null
    ? candidate
    : undefined;
};

const parseYamlSafeAsset = (
  line: string,
  pattern: RegExp,
  groupName: "path" | "url"
): string | undefined => {
  const raw = pattern.exec(line)?.groups?.[groupName];
  if (raw === undefined) {
    return undefined;
  }
  const candidate = stripYamlScalarQuotes(raw);
  return isSafeYamlAssetPath(candidate) ? candidate : undefined;
};

const parseLatestMacYaml = (
  yamlText: string,
  arch: string
): { version: string; assetPath?: string } | null => {
  let version: string | undefined;
  let fallbackPath: string | undefined;
  const fileUrls: string[] = [];
  let inFilesSection = false;

  for (const rawLine of yamlText.split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) {
      continue;
    }

    const isTopLevel = !rawLine.startsWith(" ") && !rawLine.startsWith("\t");
    if (inFilesSection) {
      if (isTopLevel && !trimmed.startsWith("-")) {
        inFilesSection = false;
      } else {
        const fileUrl = parseYamlSafeAsset(
          trimmed,
          YAML_FILE_URL_PATTERN,
          "url"
        );
        if (fileUrl !== undefined) {
          fileUrls.push(fileUrl);
        }
        continue;
      }
    }

    if (isTopLevel && YAML_FILES_HEADER_PATTERN.test(trimmed)) {
      inFilesSection = true;
      continue;
    }

    version ??= parseYamlVersionLine(trimmed);
    fallbackPath ??= parseYamlSafeAsset(trimmed, YAML_PATH_PATTERN, "path");
  }

  if (version === undefined) {
    return null;
  }
  const assetPath =
    fileUrls.length > 0 ? selectMacAssetForArch(fileUrls, arch) : fallbackPath;
  return assetPath === undefined ? { version } : { version, assetPath };
};

const formatUnknownLogMessage = (message: unknown): string => {
  if (typeof message === "string") {
    return message;
  }
  if (message instanceof Error) {
    return message.message;
  }
  if (message === null || message === undefined) {
    return "";
  }
  try {
    return JSON.stringify(message) ?? "";
  } catch {
    return "[unserializable]";
  }
};

const getCurrentAppVersion = (env: NodeJS.ProcessEnv): string => {
  try {
    const version = app?.getVersion?.();
    if (typeof version === "string" && version.trim().length > 0) {
      return version.trim();
    }
  } catch {
    // Allow execution outside a live Electron app runtime.
  }
  const envVersion = env.MALTOR_APP_VERSION ?? env.npm_package_version;
  if (envVersion !== undefined && envVersion.trim().length > 0) {
    return envVersion.trim();
  }
  return "0.0.0";
};

const encodeAssetPathSegment = (segment: string): string =>
  // Preserve already-valid %XX escapes without double-encoding, while encoding raw unsafe characters.
  segment.replaceAll(
    URL_PERCENT_OR_RAW_SEGMENT_PATTERN,
    (_match, pct: string | undefined, raw: string | undefined) =>
      pct ?? encodeURIComponent(raw ?? "")
  );

const buildDownloadUrl = (endpoint: string, assetPath?: string): string => {
  const base = endpoint.replace(/\/+$/u, "");
  if (assetPath === undefined) {
    return base;
  }
  const encodedPath = assetPath
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeAssetPathSegment(segment))
    .join("/");
  const candidate = encodedPath.length > 0 ? `${base}/${encodedPath}` : base;
  const sanitized = sanitizeExternalUrl(candidate);
  if (sanitized !== null && sanitized.startsWith("https://")) {
    return sanitized;
  }
  return base;
};

type ManifestFetchResult =
  | { ok: true; endpoint: string; version: string; assetPath?: string }
  | { ok: false; error: string };

const resolveMacAppBundlePath = (execPath: string): string | null => {
  let current = path.resolve(execPath);
  while (!current.toLowerCase().endsWith(".app")) {
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
  return current;
};

const runCodesignCallback = (
  args: readonly string[],
  onDone: (
    failure: ExecFileException | null,
    output: { stdout: string; stderr: string }
  ) => void
): void => {
  execFile(
    "codesign",
    args,
    { encoding: "utf-8", timeout: CODESIGN_PROBE_TIMEOUT_MS },
    (failure, stdout, stderr) => {
      onDone(failure, { stdout, stderr });
    }
  );
};

const runCodesign = promisify(runCodesignCallback);

/**
 * Determine whether `codesign -dv` stderr metadata represents a real Developer
 * ID signature rather than an ad-hoc / unsigned Mach-O seal.
 */
export const isDeveloperIdCodesignOutput = (stderr: string): boolean => {
  if (CODESIGN_ADHOC_PATTERN.test(stderr)) {
    return false;
  }
  const teamId = CODESIGN_TEAM_ID_PATTERN.exec(stderr)?.groups?.teamId?.trim();
  if (teamId === undefined || teamId.length === 0) {
    return false;
  }
  return teamId.toLowerCase() !== "not set";
};

const defaultProbeCodeSigned = async (
  execPath: string = process.execPath
): Promise<boolean> => {
  const bundlePath = resolveMacAppBundlePath(execPath);
  if (bundlePath === null) {
    return false;
  }
  try {
    await runCodesign(["--verify", "--strict", bundlePath]);
    const { stderr } = await runCodesign(["-dv", bundlePath]);
    return isDeveloperIdCodesignOutput(stderr);
  } catch {
    return false;
  }
};

const validateHttpsRedirectUrl = (
  rawLocation: string,
  baseUrl: string
): string => {
  if (hasControlCharacters(rawLocation)) {
    throw new Error("Updater redirect Location contains control characters");
  }
  const trimmed = rawLocation.trim();
  if (trimmed.length === 0) {
    throw new Error("Updater redirect Location header is empty");
  }
  if (trimmed.includes("://") && hasAuthorityAtSign(trimmed)) {
    throw new Error(
      "Updater redirect Location must not contain embedded credentials (@)"
    );
  }
  if (trimmed.startsWith("//") && hasAuthorityAtSign(`https:${trimmed}`)) {
    throw new Error(
      "Updater redirect Location must not contain embedded credentials (@)"
    );
  }

  let resolved: URL;
  try {
    resolved = new URL(trimmed, baseUrl);
  } catch {
    throw new Error(`Invalid updater redirect Location URL: ${trimmed}`);
  }
  if (resolved.protocol !== "https:") {
    throw new Error(
      `Rejected non-HTTPS updater redirect downgrade to ${resolved.protocol}`
    );
  }
  if (resolved.username.length > 0 || resolved.password.length > 0) {
    throw new Error(
      "Updater redirect Location must not contain embedded credentials"
    );
  }
  if (resolved.hostname.length === 0) {
    throw new Error("Updater redirect Location is missing a hostname");
  }
  const { href } = resolved;
  if (href.length > MAX_ENDPOINT_LENGTH || hasControlCharacters(href)) {
    throw new Error("Updater redirect Location exceeded safety constraints");
  }
  return href;
};

const readBoundedResponseText = async (
  response: Response,
  maxBytes: number,
  manifestUrl: string
): Promise<{ ok: true; text: string } | { ok: false; error: string }> => {
  const contentLengthHeader = response.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader.trim());
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await response.body?.cancel().catch(() => null);
      return {
        ok: false,
        error: `Manifest from ${manifestUrl} exceeded size limit`,
      };
    }
  }

  if (response.body !== null && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];

    const readNext = async (
      totalBytes: number
    ): Promise<
      { ok: true; totalBytes: number } | { ok: false; error: string }
    > => {
      const readResult = await reader.read();
      if (readResult.done) {
        return { ok: true, totalBytes };
      }
      const chunk: unknown = readResult.value;
      if (chunk instanceof Uint8Array) {
        const nextTotal = totalBytes + chunk.byteLength;
        if (nextTotal > maxBytes) {
          await reader.cancel().catch(() => null);
          return {
            ok: false,
            error: `Manifest from ${manifestUrl} exceeded size limit`,
          };
        }
        chunks.push(chunk);
        return await readNext(nextTotal);
      }
      return await readNext(totalBytes);
    };

    try {
      const result = await readNext(0);
      if (!result.ok) {
        return result;
      }
      const combined = Buffer.concat(chunks, result.totalBytes);
      return { ok: true, text: combined.toString("utf-8") };
    } finally {
      reader.releaseLock();
    }
  }

  const text = await response.text();
  if (Buffer.byteLength(text, "utf-8") > maxBytes) {
    return {
      ok: false,
      error: `Manifest from ${manifestUrl} exceeded size limit`,
    };
  }
  return { ok: true, text };
};

const fetchUnsignedManifest = async (
  endpoint: string,
  fetchImpl: typeof fetch,
  arch: string
): Promise<ManifestFetchResult> => {
  const initialUrl = `${endpoint}/latest-mac.yml`;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, MANIFEST_FETCH_TIMEOUT_MS);
  timer.unref?.();

  const followRedirects = async (
    currentUrl: string,
    hop: number
  ): Promise<
    { ok: true; url: string; response: Response } | { ok: false; error: string }
  > => {
    const response = await fetchImpl(currentUrl, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
    });
    if (REDIRECT_STATUS_CODES.has(response.status)) {
      await response.body?.cancel().catch(() => null);
      if (hop >= MAX_MANIFEST_REDIRECT_HOPS) {
        return {
          ok: false,
          error: `Manifest redirect chain from ${initialUrl} exceeded ${MAX_MANIFEST_REDIRECT_HOPS} hops`,
        };
      }
      const location = response.headers.get("location");
      if (location === null) {
        return {
          ok: false,
          error: `Redirect response (${response.status}) from ${currentUrl} missing Location header`,
        };
      }
      const nextUrl = validateHttpsRedirectUrl(location, currentUrl);
      return await followRedirects(nextUrl, hop + 1);
    }
    return { ok: true, url: currentUrl, response };
  };

  try {
    const fetched = await followRedirects(initialUrl, 0);
    if (!fetched.ok) {
      return fetched;
    }
    const { response, url: finalUrl } = fetched;
    if (!response.ok) {
      await response.body?.cancel().catch(() => null);
      return {
        ok: false,
        error: `HTTP ${response.status} from ${finalUrl}`,
      };
    }

    const bodyResult = await readBoundedResponseText(
      response,
      MAX_MANIFEST_BYTES,
      finalUrl
    );
    if (!bodyResult.ok) {
      return bodyResult;
    }

    const parsed = parseLatestMacYaml(bodyResult.text, arch);
    if (parsed === null) {
      return {
        ok: false,
        error: `Invalid latest-mac.yml payload from ${finalUrl}`,
      };
    }
    return {
      ok: true,
      endpoint,
      version: parsed.version,
      ...(parsed.assetPath === undefined
        ? {}
        : { assetPath: parsed.assetPath }),
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? redactSensitiveText(error.message)
          : formatUnknownLogMessage(error),
    };
  } finally {
    clearTimeout(timer);
  }
};

export const createDesktopUpdater = (
  options: DesktopUpdaterOptions
): DesktopUpdater => {
  const env = options.env ?? process.env;
  const arch = options.arch ?? process.arch;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  let status: UpdaterStatus = { state: "idle" };
  let wiredAutoUpdater: AppUpdater | null = null;
  let inFlightAutoUpdater: Promise<AppUpdater> | null = null;
  let inFlightCheck: Promise<UpdaterStatus> | null = null;
  let inFlightInstall: Promise<boolean> | null = null;
  let resolvedCodeSigned: boolean | null = options.isCodeSigned ?? null;
  let inFlightCodeSignProbe: Promise<boolean> | null = null;

  const setStatus = (next: UpdaterStatus): UpdaterStatus => {
    status = next;
    return { ...status };
  };

  const getStatus = (): UpdaterStatus => ({ ...status });

  const isUnsignedDarwinBuild = async (): Promise<boolean> => {
    if (options.platform !== "darwin") {
      return false;
    }
    if (resolvedCodeSigned !== null) {
      return !resolvedCodeSigned;
    }
    if (!options.isPackaged) {
      return false;
    }
    if (inFlightCodeSignProbe === null) {
      const probe = options.probeCodeSigned ?? defaultProbeCodeSigned;
      inFlightCodeSignProbe = probe()
        .catch(() => false)
        .then((signed) => {
          resolvedCodeSigned = signed;
          return signed;
        })
        .finally(() => {
          inFlightCodeSignProbe = null;
        });
    }
    const signed = await inFlightCodeSignProbe;
    return !signed;
  };

  const ensureAutoUpdater = async (): Promise<AppUpdater> => {
    if (wiredAutoUpdater !== null) {
      return wiredAutoUpdater;
    }
    if (inFlightAutoUpdater !== null) {
      return await inFlightAutoUpdater;
    }
    const promise = (async (): Promise<AppUpdater> => {
      const { autoUpdater } = await import("electron-updater");
      autoUpdater.autoDownload = true;
      autoUpdater.autoInstallOnAppQuit = false;
      if (options.logger !== undefined) {
        const desktopLogger = options.logger;
        autoUpdater.logger = {
          info: (message?: unknown) => {
            desktopLogger.info(formatUnknownLogMessage(message));
          },
          warn: (message?: unknown) => {
            desktopLogger.warn(formatUnknownLogMessage(message));
          },
          error: (message?: unknown) => {
            desktopLogger.error(formatUnknownLogMessage(message));
          },
        };
      }

      autoUpdater.on("checking-for-update", () => {
        setStatus({ state: "checking" });
      });
      autoUpdater.on("update-available", (info) => {
        setStatus({ state: "available", version: info.version });
      });
      autoUpdater.on("download-progress", () => {
        setStatus({
          state: "downloading",
          ...(status.version === undefined ? {} : { version: status.version }),
        });
      });
      autoUpdater.on("update-downloaded", (event) => {
        setStatus({ state: "downloaded", version: event.version });
      });
      autoUpdater.on("update-not-available", (info) => {
        setStatus({ state: "idle", version: info.version });
      });
      autoUpdater.on("error", (error) => {
        setStatus({
          state: "error",
          message: redactSensitiveText(error.message),
        });
      });

      wiredAutoUpdater = autoUpdater;
      return autoUpdater;
    })().finally(() => {
      inFlightAutoUpdater = null;
    });
    inFlightAutoUpdater = promise;
    return await promise;
  };

  const handleUnsignedManifest = async (
    manifest: Extract<ManifestFetchResult, { ok: true }>,
    currentVersion: string,
    interactive: boolean
  ): Promise<UpdaterStatus> => {
    if (compareSemver(manifest.version, currentVersion) > 0) {
      const downloadUrl = buildDownloadUrl(
        manifest.endpoint,
        manifest.assetPath
      );
      const next = setStatus({
        state: "unsupported-unsigned",
        version: manifest.version,
        downloadUrl,
        message: `Maltor ${manifest.version} is available. Download manually because this macOS build is unsigned.`,
      });

      const choice = await options.showDialog({
        type: "info",
        title: "Update Available",
        message: `Maltor ${manifest.version} is available`,
        detail:
          "Automatic in-app updates require a code-signed macOS build. Open the release download page in your browser?",
        buttons: ["Download Update", "Later"],
        defaultId: 0,
        cancelId: 1,
      });
      if (choice === 0) {
        await options.openExternal(downloadUrl);
      }
      return next;
    }

    const upToDate = setStatus({
      state: "idle",
      version: currentVersion,
      message: "Maltor is up to date",
    });
    if (interactive) {
      await options.showDialog({
        type: "info",
        title: "No Updates Available",
        message: `Maltor ${currentVersion} is up to date.`,
        buttons: ["OK"],
        defaultId: 0,
      });
    }
    return upToDate;
  };

  const checkUnsignedDarwin = async (
    endpoints: readonly string[],
    interactive: boolean
  ): Promise<UpdaterStatus> => {
    const currentVersion = getCurrentAppVersion(env);

    const tryEndpoint = async (
      index: number,
      lastError: string
    ): Promise<UpdaterStatus> => {
      const endpoint = endpoints[index];
      if (endpoint === undefined) {
        const failed = setStatus({
          state: "error",
          message: redactSensitiveText(lastError),
        });
        if (interactive) {
          await options.showDialog({
            type: "error",
            title: "Update Check Failed",
            message: "Could not check for updates.",
            detail: failed.message ?? lastError,
            buttons: ["OK"],
            defaultId: 0,
          });
        }
        return failed;
      }

      const result = await fetchUnsignedManifest(endpoint, fetchImpl, arch);
      if (result.ok) {
        return await handleUnsignedManifest(
          result,
          currentVersion,
          interactive
        );
      }
      return await tryEndpoint(index + 1, result.error);
    };

    return await tryEndpoint(
      0,
      "Failed to fetch latest-mac.yml from updater endpoints"
    );
  };

  const performRequestInstallAndRestart = async (): Promise<boolean> => {
    if (!options.isPackaged || (await isUnsignedDarwinBuild())) {
      return false;
    }
    if (status.state !== "downloaded") {
      return false;
    }

    if (options.hasBlockingWork()) {
      const choice = await options.showDialog({
        type: "warning",
        title: "Active Work in Progress",
        message: "Install update and restart Maltor now?",
        detail:
          "Active agent runs or unsaved work are still in progress. Restarting now will stop local background work.",
        buttons: ["Install and Restart", "Cancel"],
        defaultId: 1,
        cancelId: 1,
      });
      if (choice !== 0) {
        return false;
      }
    }

    const updater = await ensureAutoUpdater();
    await options.beforeQuitAndInstall();
    updater.quitAndInstall();
    return true;
  };

  const requestInstallAndRestart = async (): Promise<boolean> => {
    if (inFlightInstall !== null) {
      return await inFlightInstall;
    }
    const promise = performRequestInstallAndRestart().finally(() => {
      inFlightInstall = null;
    });
    inFlightInstall = promise;
    return await promise;
  };

  const notifyInteractiveSignedResult = async (): Promise<void> => {
    if (status.state === "downloaded") {
      const choice = await options.showDialog({
        type: "info",
        title: "Update Ready to Install",
        message: `Maltor ${status.version ?? ""} has been downloaded.`,
        detail: "Restart Maltor to finish installing the update?",
        buttons: ["Install and Restart", "Later"],
        defaultId: 0,
        cancelId: 1,
      });
      if (choice === 0) {
        await requestInstallAndRestart();
      }
      return;
    }
    if (status.state === "idle") {
      await options.showDialog({
        type: "info",
        title: "No Updates Available",
        message: `Maltor ${getCurrentAppVersion(env)} is up to date.`,
        buttons: ["OK"],
        defaultId: 0,
      });
    }
  };

  const finalizeSignedCheckStatus = async (
    result: UpdateCheckResult | null
  ): Promise<void> => {
    if (result?.downloadPromise !== undefined) {
      await result.downloadPromise;
      if (
        status.state === "available" ||
        status.state === "downloading" ||
        status.state === "checking"
      ) {
        const downloadedVersion = result.updateInfo?.version ?? status.version;
        setStatus({
          state: "downloaded",
          ...(downloadedVersion === undefined
            ? {}
            : { version: downloadedVersion }),
        });
      }
      return;
    }

    if (status.state !== "checking") {
      return;
    }

    const remoteVersion = result?.updateInfo?.version;
    const currentVersion = getCurrentAppVersion(env);
    if (
      remoteVersion !== undefined &&
      compareSemver(remoteVersion, currentVersion) > 0
    ) {
      setStatus({ state: "available", version: remoteVersion });
      return;
    }
    setStatus({
      state: "idle",
      ...(remoteVersion === undefined ? {} : { version: remoteVersion }),
    });
  };

  const checkSignedEndpoints = async (
    endpoints: readonly string[],
    interactive: boolean
  ): Promise<UpdaterStatus> => {
    const updater = await ensureAutoUpdater();

    const tryEndpoint = async (
      index: number,
      lastError: string
    ): Promise<UpdaterStatus> => {
      const endpoint = endpoints[index];
      if (endpoint === undefined) {
        const failed = setStatus({ state: "error", message: lastError });
        if (interactive) {
          await options.showDialog({
            type: "error",
            title: "Update Check Failed",
            message: "Could not check for updates.",
            detail: lastError,
            buttons: ["OK"],
            defaultId: 0,
          });
        }
        return failed;
      }

      try {
        updater.setFeedURL({ provider: "generic", url: endpoint });
        const result = await updater.checkForUpdates();
        await finalizeSignedCheckStatus(result);

        if (interactive) {
          await notifyInteractiveSignedResult();
        }
        return getStatus();
      } catch (error) {
        const message =
          error instanceof Error
            ? redactSensitiveText(error.message)
            : formatUnknownLogMessage(error);
        options.logger?.warn("Updater endpoint check failed; trying fallback", {
          endpoint,
          error: message,
        });
        return await tryEndpoint(index + 1, message);
      }
    };

    return await tryEndpoint(0, "Failed to check for updates");
  };

  const performCheckForUpdates = async (
    interactive: boolean
  ): Promise<UpdaterStatus> => {
    if (!options.isPackaged) {
      const idle = setStatus({
        state: "idle",
        message: "Auto-update is disabled in unpackaged development builds",
      });
      if (interactive) {
        await options.showDialog({
          type: "info",
          title: "Updates Unavailable",
          message: "Auto-update is disabled in unpackaged development builds.",
          buttons: ["OK"],
          defaultId: 0,
        });
      }
      return idle;
    }

    if (status.state === "downloaded") {
      if (interactive) {
        await notifyInteractiveSignedResult();
      }
      return getStatus();
    }

    let endpoints: string[];
    try {
      endpoints = resolveUpdaterEndpoints(env.MALTOR_UPDATER_ENDPOINTS);
    } catch (error) {
      const message =
        error instanceof Error
          ? redactSensitiveText(error.message)
          : "Invalid updater endpoints configuration";
      options.logger?.error("Invalid updater endpoints configuration", {
        message,
      });
      const failed = setStatus({ state: "error", message });
      if (interactive) {
        await options.showDialog({
          type: "error",
          title: "Invalid Update Configuration",
          message:
            "Could not check for updates due to invalid endpoint configuration.",
          detail: message,
          buttons: ["OK"],
          defaultId: 0,
        });
      }
      return failed;
    }

    setStatus({ state: "checking" });

    if (await isUnsignedDarwinBuild()) {
      return await checkUnsignedDarwin(endpoints, interactive);
    }
    return await checkSignedEndpoints(endpoints, interactive);
  };

  const checkForUpdates = async (checkOptions?: {
    interactive?: boolean;
  }): Promise<UpdaterStatus> => {
    const interactive = checkOptions?.interactive === true;
    if (inFlightCheck !== null) {
      return await inFlightCheck;
    }
    const promise = performCheckForUpdates(interactive).finally(() => {
      inFlightCheck = null;
    });
    inFlightCheck = promise;
    return await promise;
  };

  return {
    checkForUpdates,
    requestInstallAndRestart,
    getStatus,
  };
};
