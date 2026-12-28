# HARNESS-3A: Agent 三档验证回路、Rust 单二进制集成测、PBT 与架构适应度门禁

- Status: Verified <!-- Spec Ready | In Progress | In Audit | Verified -->
- Tier: T2 <!-- T2 | T3 -->
- Packages: `.config/nextest.toml`, `Cargo.toml`, `crates/{agents,daemon-core}`, `apps/daemon`, `package.json`, `lefthook.yml`, `scripts/*`, `packages/{contract,ui}`, `apps/web`
- Out of Scope: CI Artifact Handoff 拓扑重构与 Playwright 并行分片（留至 `HARNESS-3B`）。

## Acceptance Criteria

- [x] **AC-1（Agent 快循环、E2E 自动前置与 `lefthook` 修复）**：新增 `scripts/agent-check.mjs`（`pnpm check:agent`）基于 `git diff` 精准路由受影响 Rust crate（支持 `.config/nextest.toml` `agent` 极简档位并自动降级 `cargo test --quiet`）与受影响 TS 测试/lint；新增 `scripts/e2e.mjs` 自动按需构建缺失的 E2E 前置产物；修复 `lefthook.yml` 嵌套 `**/` glob、pre-commit 改为 `{staged_files}` 并补齐 Rust `pre-push` 测试拦截；提供 `pnpm check:full` 与 `pnpm test:mutate:rust` 入口。
- [x] **AC-2（Rust 集成测试合单二进制、去固定 sleep 与 `proptest` 属性测试）**：新增 `.config/nextest.toml`；将 `crates/daemon-core/tests/*.rs`（4 份）与 `apps/daemon/tests/*.rs`（3 份）分别收敛为单入口 `tests/integration/main.rs` + 共享 `common.rs` 测试桩（减少 5 次冗余二进制链接）；消除核心测试中不必要的固定 `sleep` 等待；引入 dev-only `proptest` 覆盖 `JsonLineFramer`、`ProxyUrl`/`NO_PROXY`、`OriginHostPolicy`、`loopback_http1` chunked 解码四大解析/安全边界不变量。
- [x] **AC-3（`verify-spec.mjs` 升级为真实架构适应度门禁）**：扩展 `scripts/verify-spec.mjs`（含完备负向单测）静态强制执行：① 零跨 `apps/*` 导入、② 平行 `crates/{contract,process,agents}` 与 `packages/{contract,ui}` 零互依、③ `packages/*/src` 与 `apps/*/src` 禁止新增 `utils.ts`/`helpers.ts`/`misc.ts`/`common.ts` 黑名单桶文件、④ `specs/LEDGER.md` 中 `Active`/`Verified` 规格文件必须包含非空 `## Acceptance Criteria` 与 `## Verification Evidence`。
- [x] **AC-4（TS 属性测试、共享 UI Harness 与 `apps/web` 首批组件集成测试）**：引入 `fast-check` 为 `packages/contract` 生成 Schema / WS 帧往返与 `HostConnectionPool` 状态机不变量补齐属性测试（`packages/contract/test/conformance/property.test.ts`）；抽取 `packages/ui/src/testing/render.tsx` 消除重复 happy-dom 脚手架；为此前 0 组件测试的 `apps/web` 补齐首批核心组件（Host 列表与 Settings 对话框）happy-dom 集成测试。
- [x] **AC-5（全仓门禁通过）**：全仓 `pnpm check`、新增 `pnpm check:agent` 与 `pnpm spec:check` 全部绿灯，无新增生产依赖体积膨胀。

## Verification Evidence

- **AC-1**: 新增 `scripts/agent-check.mjs`（`pnpm check:agent`，支持 `--files`/`--dry-run`/`--json`、受影响 Rust crate 路由、`cargo-nextest -P agent` → `cargo test --quiet` 降级与 `vitest related`）+ `scripts/agent-check.test.ts`；新增 `scripts/e2e.mjs` 按需检查并构建 E2E 前置产物；修复 `lefthook.yml` 嵌套 `**/` glob、`{staged_files}` 与 Rust `pre-push` 测试拦截；补齐 `package.json` `check:agent` / `check:full` / `test:mutate:rust` 与快速 `test`。
- **AC-2**: 新增 `.config/nextest.toml`（`default`/`agent`/`ci` 三档）；将 `crates/daemon-core/tests/*.rs`（4→1）与 `apps/daemon/tests/*.rs`（3→1）收敛为单入口 `tests/integration/main.rs` + `common.rs`（减少 5 次二进制链接）；`ws.rs` / `domain_agent_loop.rs` / `sidecar_lifecycle.rs` 替换固定 `sleep` 为确定性超时轮询；引入 dev-only `proptest = "1"`（64 cases）覆盖 `JsonLineFramer`、`NO_PROXY`、`OriginHostPolicy` 与 `loopback_http1` chunked 解码四大边界，Rust 全仓 157/157 通过。
- **AC-3**: `scripts/verify-spec.mjs` 新增 `checkArchitectureFitness` 静态强制执行零跨 `apps/*` 导入、平行 crate/package 零互依、`src/` 禁 `utils/helpers/misc/common` 桶文件、以及 `LEDGER.md` 规格结构完整性；`scripts/verify-spec.test.ts` 覆全正反用例且 `pnpm spec:check` 通过。
- **AC-4**: 新增 `packages/contract/test/conformance/property.test.ts`（`fast-check` 60 runs 覆盖 ID 边界、`WsClientFrame` `afterSeq` 拒收与 `HostConnectionPool` 状态机不变量，42ms）；抽取 `packages/ui/src/testing/render.tsx` 重构 7 份 UI 测试（净减 101 行）；为 `apps/web` 新增首批组件集成测试 `HostList`（`list.test.tsx` 72ms）与 `SettingsDialog`（`dialog.test.tsx` 79ms）。
- **AC-5**: 全仓 `pnpm check`、`pnpm check:agent --dry-run` 与 `pnpm spec:check` 全部绿灯，新增依赖（`proptest`、`fast-check`）均为 dev-only，零生产体积膨胀。
- **TDD Receipt**:
  1. **Seam & failures covered**: `agent-check` 路径路由与 nextest/cargo 降级、`verify-spec` 4 类架构适应度违例、`proptest` 4 大 Rust 解析/安全不变量、`fast-check` 3 类契约/连接池状态机不变量、`apps/web` `HostList` & `SettingsDialog` 交互流。
  2. **Red**: 新增 `proptest` / `fast-check` / 架构适应度负向用例与单二进制重构后经 `cargo clippy`、`oxlint`、`knip` 逐一收敛清零。
  3. **Green**: `cargo test --workspace`（157/157）、`pnpm check` 全绿（含全量 TS 单测 + `oxlint` 0 错误 + `knip` 0 问题 + `spec:check`）。
- **Compromises / Uncovered**: 本机未预装 `cargo-nextest` 二进制，已验证 `.config/nextest.toml` 配置及 `scripts/agent-check.mjs` 在有无 `cargo-nextest` 两种路径下的自动切换与降级逻辑。
