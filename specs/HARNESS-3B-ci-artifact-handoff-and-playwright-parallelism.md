# HARNESS-3B: CI Artifact Handoff、固定 `ci-gate` 与 Playwright 并行分片

- Status: Verified <!-- Spec Ready | In Progress | In Audit | Verified -->
- Tier: T2 <!-- T2 | T3 -->
- Packages: `.github/workflows/ci.yml`, `playwright.config.ts`, `e2e/*`, `apps/web/src/features/settings/components/dialog.tsx`, `scripts/verify-spec.mjs`
- Out of Scope: Release 流水线改造（已在 `HARDEN-1` 完成）。

## Acceptance Criteria

- [x] **AC-1（CI Artifact Handoff 消除重复编译）**：重构 `.github/workflows/ci.yml`：`build-js` 一次性完成格式、契约漂移、`build`、`build:design`、`MALTOR_VERIFY_EMBED_WEB=1` `embed-web` Clippy、`lint`、`spec:check`、`knip` 并上传 `ci-js-dist`；`rust` 使用静态 3-OS 矩阵 + `if:` 路径门控运行 Clippy/全仓测试并上传各 OS `ci-rust-bins-<os>`；下游 `unit-integration`、`e2e-web`、`e2e-electron` 通过 `download-artifact` 直接复用预构建产物（含 Unix `chmod +x`），不再安装 Rust 工具链或重复执行 `pnpm build` / `cargo build`。
- [x] **AC-2（固定汇总门禁 `ci-gate` 与精准路径门控）**：`changes` 补齐 `.nvmrc`/`oxlint.config.ts`/`vitest.config.ts`/`playwright.config.ts` 等配置触发、不再因 `scripts/release.mjs` 触发 3-OS Rust 全量矩阵，并新增 `desktop_relevant` 门控 `e2e-electron`；新增固定名称 `ci-gate`（`if: always()`）汇总全部上游 job 结果，作为分支保护唯一稳定 Required Check；通过 `actionlint` 与 `pnpm spec:check`。
- [x] **AC-3（Playwright 并行化、设计系统按分组独立测试与 Web a11y 覆盖）**：`playwright.config.ts` 开启并行（`fullyParallel: true`，`workers: CI ? 2 : undefined`）；`e2e/design-system-audit.spec.ts` 按 fixture 分组拆分为独立测试用例（失败精确到组件分组而非 120s 整块串联）；`e2e/web-multi-host.spec.ts` 与 `e2e/mobile-shell.spec.ts` 补齐 `@axe-core/playwright` 关键可访问性（critical/serious）断言。
- [x] **AC-4（实跑 E2E 与全仓门禁通过）**：本机实跑 `pnpm test:e2e:web`、`pnpm test:e2e:design`、`pnpm test:e2e:electron` 与全仓 `pnpm check` + `actionlint` 全部绿灯。

## Verification Evidence

- **AC-1**: `.github/workflows/ci.yml` 重构为 `build-js`（含 `mold` + 唯一 `shared-key: "v2-ci-build-js"` + `MALTOR_VERIFY_EMBED_WEB=1` Clippy + 上传 `ci-js-dist`）、`rust-ubuntu`（始终运行 `ubuntu-24.04`，上传 `ci-rust-bins-ubuntu-24.04`）与静态 2-OS 矩阵 `rust-cross-os`（`macos-15`/`windows-2025`，`if: needs.changes.outputs.runtime_native == 'true'`，上传 `ci-rust-bins-${{ matrix.os }}`）；下游 `unit-integration`、`e2e-web`、`e2e-electron-ubuntu`、`e2e-electron-cross-os` 全部清零 Rust 工具链/`mold`/`rust-cache`/`cargo build`/`pnpm build`，改由 `actions/download-artifact` 复用产物并在 Unix 上执行 `chmod +x` + `test -x` 校验。
- **AC-2**: `changes` 补齐 `.nvmrc`/`oxlint.config.ts`/`vitest.config.ts`/`playwright.config.ts` 触发并移除 `.github/workflows/*` 泛匹配（仅保留 `.github/workflows/ci.yml`，不因 `scripts/release.mjs` 触发跨 OS Rust）；新增 `desktop_relevant` 门控 `e2e-electron-*`；新增固定 `ci-gate`（`name: CI Gate`，`if: always()`）同时校验必选/条件 job 状态与 `runtime_native`/`desktop_relevant` 不可静默跳过不变量；`scripts/verify-spec.mjs` (`checkCiGateJob`) 与 `scripts/verify-spec.test.ts` 新增 `ci-gate` 与严格 job 级 `if: always()` 门禁（拒绝 `if: always() && false` 与 step 级 `if: always()` 绕过）。`actionlint .github/workflows/ci.yml .github/workflows/release.yml` 与 `pnpm spec:check` 均退出 0。
- **AC-3**: `playwright.config.ts` 启用 `fullyParallel: true` 与 CI `workers: 2`（本地省略由 Playwright 自动调度）；`e2e/design-system-audit.spec.ts` 从 `apps/design-system/src/fixtures/<group>/*.fixture.tsx` 自动发现 5 个分组并拆为 5 个独立分组审计测试 + 1 个侧栏全量对齐守卫 + 1 个 Composer/Lightbox 测试（共 7 个并行测试，8.4s 全绿）；新增 `e2e/helpers/a11y.ts` (`assertNoSeriousA11yViolations`，仅等待有限运行动画并配 1s `AbortController` 上限，跳过 `animate-spin`/shimmer 无限动画) 接入 `e2e/web-multi-host.spec.ts` 与 `e2e/mobile-shell.spec.ts`，当场捕获并修复生产代码中 `apps/web/src/features/settings/components/dialog.tsx` 4 处 `<SelectTrigger>` 缺失 `aria-label` 的 `button-name (critical)` 真实缺陷。
- **AC-4**: 本机实跑 `pnpm test:e2e:web`（3 passed, 6.6s / 复测 9.3s）、`pnpm test:e2e:design`（7 passed, 8.4s）、`pnpm test:e2e:electron`（1 passed, 3.4s）、`pnpm check`（16s，Rust 157/157 + TS 55/55 文件 901/901 用例 + `oxlint` 0 warnings/0 errors + `knip` clean + `spec:check passed`）与 `actionlint` 全部绿灯；独立跨模型读-only Verifier (`DS(high)`) 发现并闭环 2 项 P1（`waitForSettledAnimations` 无限动画挂起、`checkCiGateJob` 正则绕过）后复审签字 `[VERIFIED]`。
- **TDD Receipt**:
  - **Red**: 新增 `@axe-core/playwright` 断言后实跑 `pnpm test:e2e:web` 失败（2/3 RED），真实暴露 `apps/web/src/features/settings/components/dialog.tsx` 4 处 `<SelectTrigger>` `button-name (critical)` 无障碍缺陷；拆分 `e2e/design-system-audit.spec.ts` 后 `layouts/sidebar-rail` 立即精准定位嵌套 `[data-slot="sidebar-rail"]` 严格定位器冲突（186ms 暴露）；`scripts/verify-spec.test.ts` 新增 `ci-gate` 缺失、缺 job 级 `if: always()`、`if: always() && false` 与仅 step 级 `if: always()` 4 组负例。
  - **Green**: 补齐 4 处 `<SelectTrigger>` `aria-label`、收敛外层工作台侧栏定位器 `.first()`、在 `scripts/verify-spec.mjs` 收紧 `JOB_LEVEL_IF_ALWAYS_RE` + `steps:` 前置切片、`e2e/helpers/a11y.ts` 过滤有限动画并加 1s 上限后，三套真实 E2E（11/11，总计 19s）、`pnpm check`（16s，901+ TS + 157 Rust）与 `actionlint` 全部通过。
  - **Refactor**: 抽离 `e2e/helpers/a11y.ts` 复用跨桌面/移动端 a11y 断言，拆出 `checkCiGateJob` 满足 `oxlint` 圈复杂度 ≤ 20 约束。
- **Compromises / Uncovered**: CI Artifact Handoff 在 GitHub Actions 三端 runner 上的实际加速比与 `download-artifact` 实跑将在用户确认推送 PR #2 后验证。
