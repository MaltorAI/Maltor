import { execFileSync } from "node:child_process";

import {
  resolvePackagedElectronBinary,
  verifyPackagedSidecar,
} from "./after-pack.mjs";

/** @typedef {import("./after-pack.mjs").PackHookContext} SignHookContext */
/** @typedef {(file: string, args: readonly string[], options?: { stdio?: "inherit" | "pipe" }) => unknown} ExecFileSyncLike */
/** @typedef {{ env?: NodeJS.ProcessEnv | undefined; execFileSyncImpl?: ExecFileSyncLike | undefined; log?: ((message: string) => void) | undefined }} AfterSignDeps */

/** @param {string | undefined} value @returns {boolean} */
const nonEmpty = (value) => value !== undefined && value.trim().length > 0;

/** @param {NodeJS.ProcessEnv} [env] @returns {boolean} */
export const isMacSignedBuild = (env = process.env) =>
  env.CSC_IDENTITY_AUTO_DISCOVERY?.trim().toLowerCase() !== "false" &&
  (nonEmpty(env.CSC_LINK) || nonEmpty(env.CSC_NAME));

// Strictly read-only afterSign hook: mac.binaries signs Contents/Resources/bin/maltord deepest-first
// BEFORE Maltor.app is sealed and notarized. Running `codesign --force` here would invalidate CodeResources.
/** @param {SignHookContext} context @param {AfterSignDeps} [deps] @returns {void} */
export default function afterSign(context, deps = {}) {
  const env = deps.env ?? process.env;
  const execFile = deps.execFileSyncImpl ?? execFileSync;
  const log = deps.log ?? ((msg) => process.stdout.write(`${msg}\n`));

  const { sidecarName, sidecarPath } = verifyPackagedSidecar(context);

  if (context.electronPlatformName !== "darwin") {
    log(
      `[after-sign] Verified ${sidecarName} for ${context.electronPlatformName}; no extra macOS signature verification required.`
    );
    return;
  }

  if (!isMacSignedBuild(env)) {
    log(
      "[after-sign] Unsigned macOS build detected (no CSC_LINK / CSC_NAME or CSC_IDENTITY_AUTO_DISCOVERY=false); skipping codesign verification."
    );
    return;
  }

  const appBundlePath = resolvePackagedElectronBinary(context);
  execFile("codesign", ["--verify", "--strict", sidecarPath], {
    stdio: "inherit",
  });
  execFile("codesign", ["--verify", "--deep", "--strict", appBundlePath], {
    stdio: "inherit",
  });
  log(`[after-sign] Verified macOS sidecar and bundle seal: ${appBundlePath}`);
}
