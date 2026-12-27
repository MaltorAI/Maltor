# Release, Updater, and Signing Configuration

Operational checklist for configuring GitHub Actions release secrets, updater domains, Cloudflare Pages/R2 delivery, and OS code signing in `.github/workflows/release.yml`.

All credentials belong in GitHub **Settings → Secrets and variables → Actions** and are never committed to the repository.

---

## 0. Domain, Subdomain & Bundle Identifier Conventions

Primary domain: **`maltorai.com`**. Keep identifiers and URLs aligned across every surface:

| Surface / Role | Canonical Value | Notes |
| --- | --- | --- |
| **Desktop Bundle ID** | `com.maltorai.desktop` | Configured in [`apps/desktop/tauri.conf.json`](../../apps/desktop/tauri.conf.json) |
| **Mobile Bundle ID** | `com.maltorai.mobile` | Reserved for Expo iOS/Android companion (`apps/mobile`) |
| **Deep-Link Scheme** | `maltor://` | Short scheme shared across desktop and mobile |
| **Site & Docs** | `https://maltorai.com` (`https://maltorai.com/docs`) | Referenced by native Help menu in [`apps/desktop/src/menu.rs`](../../apps/desktop/src/menu.rs) |
| **Static Web Workbench** | `https://app.maltorai.com` | Cloudflare Pages hosting `apps/web/dist` |
| **Releases & Updater** | `https://releases.maltorai.com` | Cloudflare R2 custom domain (`https://releases.maltorai.com/latest.json`) |
| **E2EE WebSocket Relay** | `https://relay.maltorai.com` | Managed Cloudflare Workers + Durable Objects relay (`relayUrl` remains user-configurable) |

---

## 1. GitHub Secrets & Variables Matrix

| Capability | GitHub Secrets / Variables | Type | Behavior When Unset |
| --- | --- | --- | --- |
| **GitHub Releases** | Built-in `GITHUB_TOKEN` (no manual setup) | Automatic | Always enabled on `v*` tag releases (authoritative archive and fallback download source) |
| **Tauri Updater Signing** _(required for `v*` tags)_ | `TAURI_SIGNING_PRIVATE_KEY`<br>`TAURI_UPDATER_PUBKEY`<br>`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` _(optional)_ | Secret<br>Secret<br>Secret | Fails closed on non-dry-run releases (`dry_run: true` generates an ephemeral keypair for verification) |
| **Cloudflare R2** _(zero-egress primary mirror)_ | `R2_ACCESS_KEY_ID`<br>`R2_SECRET_ACCESS_KEY`<br>`R2_ENDPOINT`<br>`R2_BUCKET`<br>`R2_PUBLIC_BASE_URL` | Secret<br>Secret<br>Variable<br>Variable<br>Variable | Gracefully skipped; `latest.json` and `download-manifest.json` fall back to GitHub Releases |
| **Cloudflare Pages** _(static `apps/web`)_ | `CLOUDFLARE_API_TOKEN`<br>`CLOUDFLARE_ACCOUNT_ID`<br>`CLOUDFLARE_PAGES_PROJECT` | Secret<br>Secret<br>Variable | Gracefully skipped |
| **Extra Download Mirrors** _(optional)_ | `MALTOR_DOWNLOAD_MIRROR_URLS`<br>`MALTOR_MIRROR_TARGETS`<br>`MIRROR_AWS_ACCESS_KEY_ID` / `MIRROR_AWS_SECRET_ACCESS_KEY`<br>`MIRROR_AWS_REGION` | Variable<br>Secret/Variable<br>Secret<br>Variable | Gracefully skipped (`sync-mirrors.mjs` exits 0 as no-op) |
| **macOS Signing & Notarization** _(optional)_ | `APPLE_CERTIFICATE`<br>`APPLE_CERTIFICATE_PASSWORD`<br>`APPLE_SIGNING_IDENTITY`<br>`APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID` _(or App Store Connect API Key `APPLE_API_KEY` / `APPLE_API_ISSUER` / `APPLE_API_KEY_ID`)_ | Secret | Produces unsigned/unnotarized `.dmg` and `.app.tar.gz` bundles |
| **Windows Authenticode** _(optional)_ | `WINDOWS_CERTIFICATE`<br>`WINDOWS_CERTIFICATE_PASSWORD` | Secret | Produces unsigned NSIS `-setup.exe` installers |

---

## 2. Step-by-Step Setup Reminders

### 2.1 Tauri Updater Keypair (Required Before First `v*` Tag)

1. Generate a minisign keypair locally (keep the private key in a password manager; never commit it):
   ```bash
   pnpm dlx @tauri-apps/cli@2 signer generate -w ~/.maltor-updater.key
   ```
2. Copy the private key content into GitHub Secret `TAURI_SIGNING_PRIVATE_KEY` (and password into `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if set).
3. Copy the `.pub` file content into GitHub Secret `TAURI_UPDATER_PUBKEY`.
4. **Never rotate or lose this keypair casually**: installed desktop clients verify updates against the public key baked into their shipped binary.

### 2.2 Cloudflare R2 & Public Download Domain

1. Create an R2 bucket (e.g., `maltor-releases`) and an R2 API Token (**R2 Object Storage → Manage R2 API Tokens → Create API Token**) scoped to **Object Read & Write** on that bucket only.
2. Set `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, and `R2_ENDPOINT` (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com` — private S3 API endpoint for CI uploads only, not for public downloads).
3. Expose the bucket publicly and set `R2_PUBLIC_BASE_URL`:
   - **Custom Domain (production)**: attach `https://releases.maltorai.com` under **Bucket → Settings → Custom Domains** (automatic HTTPS, zero egress fees, no `r2.dev` rate limits) and set `R2_PUBLIC_BASE_URL=https://releases.maltorai.com`.
   - **`*.r2.dev` Public Development URL (testing only)**: enable under bucket settings (`https://pub-<id>.r2.dev`) to test before DNS cutover; subject to Cloudflare rate limits.
4. **Client updater config**: [`apps/desktop/tauri.conf.json`](../../apps/desktop/tauri.conf.json) already points `plugins.updater.endpoints[0]` to `https://releases.maltorai.com/latest.json` with GitHub Releases `latest.json` as the fallback entry; only edit it if testing against a temporary `*.r2.dev` URL or alternate domain.
5. **Caching hygiene**: versioned release artifacts (`<tag>/*`) are content-immutable (`public, max-age=31536000, immutable`), while root manifests (`latest.json`, `SHA256SUMS`, `download-manifest.json`) must use short-TTL revalidation (`public, max-age=60, must-revalidate`) so edge caches serve new releases promptly.

### 2.3 Cloudflare Pages (Static Web Workbench)

1. Create a Cloudflare Pages project bound to `https://app.maltorai.com` and set `CLOUDFLARE_API_TOKEN` (Cloudflare Pages Edit scope), `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_PAGES_PROJECT`.
2. Users connecting `https://app.maltorai.com` to a local `maltord` must explicitly add `https://app.maltorai.com` to `MALTOR_ALLOWED_ORIGINS` (or `--allowed-origin`) on `maltord`.

### 2.4 OS Code Signing (Before Public Beta / GA)

- **macOS**: Requires an Apple Developer Program account (`$99/yr`), Developer ID Application `.p12` certificate, and Apple notarization so Gatekeeper does not flag downloaded `.dmg` files as damaged. Prefer App Store Connect API Key credentials (`APPLE_API_KEY`, `APPLE_API_ISSUER`, `APPLE_API_KEY_ID`) over `APPLE_ID` + app-specific password when enabling notarization.
- **Windows**: Unsigned NSIS installers trigger Microsoft Defender SmartScreen warnings. Options for public open-source releases include **SignPath Foundation** (free for eligible open-source projects) or **Microsoft Azure Trusted Signing**.

---

## 3. Minimal Launch Order

1. **Zero-domain / `$0` initial release**: configure only `TAURI_SIGNING_PRIVATE_KEY` + `TAURI_UPDATER_PUBKEY` and publish via GitHub Releases.
2. **Zero-egress CDN upgrade**: bind `https://releases.maltorai.com` on R2 and `https://app.maltorai.com` on Pages, then set `R2_*` and `CLOUDFLARE_*` Secrets/Variables (`apps/desktop/tauri.conf.json` is already pre-wired to `https://releases.maltorai.com/latest.json`).
3. **Public GA polish**: enable macOS notarization + Windows Authenticode signing, add package manager automation (`homebrew-tap` / `winget`), and separate `beta.json` vs `latest.json` update channels.
