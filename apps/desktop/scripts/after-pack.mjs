import path from "node:path";

import { FuseV1Options, FuseVersion, flipFuses } from "@electron/fuses";

import { assertRegularNonEmptyFile, sidecarBinaryName } from "./stage-prod.mjs";

export { assertRegularNonEmptyFile } from "./stage-prod.mjs";

/** @typedef {{ appOutDir: string; electronPlatformName: string; packager: { executableName?: string | undefined; appInfo: { productFilename: string; sanitizedName?: string | undefined } } }} PackHookContext */
/** @typedef {{ flipFusesImpl?: typeof flipFuses | undefined }} AfterPackDeps */

/** @type {Readonly<import("@electron/fuses").FuseV1Config>} */
export const MALTOR_ELECTRON_FUSES = Object.freeze({
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableCookieEncryption]: true,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
});

// On macOS, resetAdHocDarwinSignature re-seals the ad-hoc Mach-O signature after fuse mutation so unsigned arm64 builds launch cleanly.
/** @param {string} electronPlatformName @returns {import("@electron/fuses").FuseV1Config} */
export const buildFusesConfig = (electronPlatformName) => ({
  ...MALTOR_ELECTRON_FUSES,
  ...(electronPlatformName === "darwin"
    ? { resetAdHocDarwinSignature: true }
    : {}),
});

/** @param {PackHookContext} context @returns {string} */
export const resolvePackagedElectronBinary = (context) => {
  const { appOutDir, electronPlatformName, packager } = context;
  const { productFilename, sanitizedName } = packager.appInfo;
  if (electronPlatformName === "darwin") {
    return path.join(appOutDir, `${productFilename}.app`);
  }
  if (electronPlatformName === "win32") {
    return path.join(appOutDir, `${productFilename}.exe`);
  }
  if (electronPlatformName === "linux") {
    const executableName =
      packager.executableName ??
      sanitizedName?.toLowerCase() ??
      productFilename.toLowerCase();
    return path.join(appOutDir, executableName);
  }
  throw new Error(
    `Unsupported electronPlatformName in afterPack: "${electronPlatformName}"`
  );
};

/** @param {PackHookContext} context @returns {string} */
export const resolvePackagedResourcesDir = (context) => {
  const { appOutDir, electronPlatformName } = context;
  if (electronPlatformName === "darwin") {
    return path.join(
      resolvePackagedElectronBinary(context),
      "Contents",
      "Resources"
    );
  }
  if (electronPlatformName === "win32" || electronPlatformName === "linux") {
    return path.join(appOutDir, "resources");
  }
  throw new Error(
    `Unsupported electronPlatformName in afterPack: "${electronPlatformName}"`
  );
};

/** @param {PackHookContext} context @returns {{ resourcesDir: string; sidecarName: string; sidecarPath: string }} */
export const verifyPackagedSidecar = (context) => {
  const resourcesDir = resolvePackagedResourcesDir(context);
  const sidecarName = sidecarBinaryName(context.electronPlatformName);
  const sidecarPath = path.join(resourcesDir, "bin", sidecarName);
  assertRegularNonEmptyFile(
    sidecarPath,
    `Packaged sidecar binary (${sidecarName})`
  );
  return { resourcesDir, sidecarName, sidecarPath };
};

/** @param {PackHookContext} context @returns {{ resourcesDir: string; sidecarPath: string; rendererIndexPath: string }} */
export const verifyPackagedResources = (context) => {
  const { resourcesDir, sidecarPath } = verifyPackagedSidecar(context);
  const rendererIndexPath = path.join(resourcesDir, "renderer", "index.html");
  assertRegularNonEmptyFile(rendererIndexPath, "Packaged renderer index.html");
  return { resourcesDir, sidecarPath, rendererIndexPath };
};

/** @param {PackHookContext} context @param {AfterPackDeps} [deps] @returns {Promise<void>} */
export default async function afterPack(context, deps = {}) {
  verifyPackagedResources(context);
  const binaryPath = resolvePackagedElectronBinary(context);
  const flip = deps.flipFusesImpl ?? flipFuses;
  await flip(binaryPath, buildFusesConfig(context.electronPlatformName));
}
