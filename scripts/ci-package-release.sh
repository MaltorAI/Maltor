#!/usr/bin/env bash
set -euo pipefail

# Shared release packaging step invoked by both unsigned PR dry-runs and signed release builds.
# GitHub Actions exports unset secrets as empty strings; unset them so electron-builder
# never treats empty signing secrets as configured credentials.
for var in \
  APPLE_CERTIFICATE \
  APPLE_CERTIFICATE_PASSWORD \
  APPLE_API_KEY \
  APPLE_API_KEY_ID \
  APPLE_API_ISSUER \
  APPLE_ID \
  APPLE_PASSWORD \
  APPLE_TEAM_ID \
  WINDOWS_CERTIFICATE \
  WINDOWS_CERTIFICATE_PASSWORD; do
  if [ -z "${!var:-}" ]; then
    unset "${var}"
  fi
done

if [ -n "${APPLE_CERTIFICATE:-}" ]; then
  export CSC_LINK="${APPLE_CERTIFICATE}"
fi
if [ -n "${APPLE_CERTIFICATE_PASSWORD:-}" ]; then
  export CSC_KEY_PASSWORD="${APPLE_CERTIFICATE_PASSWORD}"
fi
if [ -n "${APPLE_PASSWORD:-}" ]; then
  export APPLE_APP_SPECIFIC_PASSWORD="${APPLE_PASSWORD}"
fi
if [ -n "${WINDOWS_CERTIFICATE:-}" ]; then
  export WIN_CSC_LINK="${WINDOWS_CERTIFICATE}"
fi
if [ -n "${WINDOWS_CERTIFICATE_PASSWORD:-}" ]; then
  export WIN_CSC_KEY_PASSWORD="${WINDOWS_CERTIFICATE_PASSWORD}"
fi
if [ "${RUNNER_OS_NAME}" = "macOS" ] && [ -z "${CSC_LINK:-}" ]; then
  export CSC_IDENTITY_AUTO_DISCOVERY="false"
fi

# @electron/notarize passes APPLE_API_KEY to `xcrun notarytool --key`, which expects a .p8 file path.
api_key_dir=""
api_key_p8_path=""
cleanup_api_key() {
  if [ -n "${api_key_p8_path}" ]; then
    rm -f "${api_key_p8_path}"
  fi
  if [ -n "${api_key_dir}" ]; then
    rmdir "${api_key_dir}" 2>/dev/null || true
  fi
}
trap cleanup_api_key EXIT

if [ "${RUNNER_OS_NAME}" = "macOS" ] && [ -n "${APPLE_API_KEY:-}" ]; then
  # BSD mktemp only randomizes trailing XXXXXX, so isolate AuthKey.p8 in a 0700 temp directory.
  api_key_dir="$(mktemp -d "${RUNNER_TEMP:-/tmp}/maltor-asc-key.XXXXXX")"
  chmod 700 "${api_key_dir}"
  api_key_p8_path="${api_key_dir}/AuthKey.p8"
  (
    umask 077
    case "${APPLE_API_KEY}" in
      *"BEGIN PRIVATE KEY"*)
        printf '%s\n' "${APPLE_API_KEY}" > "${api_key_p8_path}"
        ;;
      *)
        # Decode base64-encoded .p8 secrets via Node so GNU/BSD base64 flags never diverge.
        API_KEY_P8_PATH="${api_key_p8_path}" node -e '
          const fs = require("node:fs");
          const raw = (process.env.APPLE_API_KEY ?? "").replaceAll(/\s+/gu, "");
          const decoded = Buffer.from(raw, "base64").toString("utf8");
          if (!decoded.includes("BEGIN PRIVATE KEY")) {
            process.exit(1);
          }
          fs.writeFileSync(
            process.env.API_KEY_P8_PATH,
            decoded.endsWith("\n") ? decoded : decoded + "\n",
            { mode: 0o600 }
          );
        '
        ;;
    esac
  )
  chmod 600 "${api_key_p8_path}"
  if [ ! -s "${api_key_p8_path}" ] || ! grep -q 'BEGIN PRIVATE KEY' "${api_key_p8_path}"; then
    echo "::error::Failed to materialize APPLE_API_KEY into a valid .p8 private key file"
    exit 1
  fi
  export APPLE_API_KEY="${api_key_p8_path}"
fi

mkdir -p release-out
IFS=',' read -r -a targets <<< "${TARGETS}"
for target in "${targets[@]}"; do
  target="${target//[[:space:]]/}"
  [ -n "${target}" ] || continue
  case "${target}" in
    aarch64-*) eb_arch="arm64" ;;
    x86_64-*) eb_arch="x64" ;;
    *)
      echo "::error::Unsupported target architecture: ${target}"
      exit 1
      ;;
  esac

  # Build slim sidecar maltord (without embed-web) after archiving the standalone embed-web binary.
  cargo build --release -p maltord --target "${target}"
  daemon_bin="target/${target}/release/maltord"
  if [ "${RUNNER_OS_NAME}" = "Windows" ]; then
    daemon_bin="${daemon_bin}.exe"
  fi
  node apps/desktop/scripts/stage-prod.mjs \
    --web-dist apps/web/dist \
    --daemon-bin "${daemon_bin}"

  out_rel="dist/${eb_arch}"
  out_dir="apps/desktop/${out_rel}"
  rm -rf "${out_dir}"

  host_arch="x64"
  if [ "${RUNNER_ARCH_NAME}" = "ARM64" ]; then
    host_arch="arm64"
  fi

  if [ "${RUNNER_OS_NAME}" = "macOS" ]; then
    plat_flag="--mac"
    if [ "${eb_arch}" = "arm64" ]; then
      unpacked_subdir="mac-arm64"
    else
      unpacked_subdir="mac"
    fi
  elif [ "${RUNNER_OS_NAME}" = "Windows" ]; then
    plat_flag="--win"
    if [ "${eb_arch}" = "arm64" ]; then
      unpacked_subdir="win-arm64-unpacked"
    else
      unpacked_subdir="win-unpacked"
    fi
  else
    plat_flag="--linux"
    if [ "${eb_arch}" = "arm64" ]; then
      unpacked_subdir="linux-arm64-unpacked"
    else
      unpacked_subdir="linux-unpacked"
    fi
  fi

  pnpm --filter @maltor/desktop exec electron-builder \
    "${plat_flag}" "--${eb_arch}" \
    --publish never \
    -c.directories.output="${out_rel}" \
    -c.extraMetadata.version="${VERSION}"

  if [ "${eb_arch}" = "${host_arch}" ]; then
    unpacked_dir="${out_dir}/${unpacked_subdir}"
    if [ "${RUNNER_OS_NAME}" = "Linux" ]; then
      xvfb-run --auto-servernum --server-args="-screen 0 1440x900x24" \
        node apps/desktop/scripts/smoke-packaged.mjs --unpacked-dir "${unpacked_dir}"
    else
      node apps/desktop/scripts/smoke-packaged.mjs --unpacked-dir "${unpacked_dir}"
    fi
  else
    echo "Skipping packaged binary smoke for cross-compiled target ${target} on ${RUNNER_OS_NAME}/${RUNNER_ARCH_NAME}"
  fi

  if [ "${RUNNER_OS_NAME}" = "macOS" ]; then
    dmg="$(find "${out_dir}" -maxdepth 1 -type f -name '*.dmg' | head -n 1)"
    zip="$(find "${out_dir}" -maxdepth 1 -type f -name '*.zip' | head -n 1)"
    [ -n "${dmg}" ] || { echo "::error::Missing .dmg output in ${out_dir}"; exit 1; }
    [ -n "${zip}" ] || { echo "::error::Missing .zip updater output in ${out_dir}"; exit 1; }
    cp "${dmg}" "release-out/Maltor_${VERSION}_${eb_arch}.dmg"
    if [ -f "${dmg}.blockmap" ]; then
      cp "${dmg}.blockmap" "release-out/Maltor_${VERSION}_${eb_arch}.dmg.blockmap"
    fi
    cp "${zip}" "release-out/Maltor_${VERSION}_${eb_arch}.zip"
    if [ -f "${zip}.blockmap" ]; then
      cp "${zip}.blockmap" "release-out/Maltor_${VERSION}_${eb_arch}.zip.blockmap"
    fi
  elif [ "${RUNNER_OS_NAME}" = "Windows" ]; then
    exe="$(find "${out_dir}" -maxdepth 1 -type f -name '*.exe' | head -n 1)"
    [ -n "${exe}" ] || { echo "::error::Missing NSIS .exe output in ${out_dir}"; exit 1; }
    cp "${exe}" "release-out/Maltor_${VERSION}_${eb_arch}-setup.exe"
    if [ -f "${exe}.blockmap" ]; then
      cp "${exe}.blockmap" "release-out/Maltor_${VERSION}_${eb_arch}-setup.exe.blockmap"
    fi
  else
    appimage="$(find "${out_dir}" -maxdepth 1 -type f -name '*.AppImage' | head -n 1)"
    deb="$(find "${out_dir}" -maxdepth 1 -type f -name '*.deb' | head -n 1)"
    [ -n "${appimage}" ] || { echo "::error::Missing .AppImage output in ${out_dir}"; exit 1; }
    [ -n "${deb}" ] || { echo "::error::Missing .deb output in ${out_dir}"; exit 1; }
    deb_arch="amd64"
    if [ "${eb_arch}" = "arm64" ]; then
      deb_arch="arm64"
    fi
    cp "${appimage}" "release-out/Maltor_${VERSION}_${eb_arch}.AppImage"
    cp "${deb}" "release-out/Maltor_${VERSION}_${deb_arch}.deb"
  fi
done

ls -la release-out
