# WAVE-3C: `HostConnectionPool` 净室下沉至 `packages/contract`、`apps/web` 切换新 SDK 与平板触控热区适配

- Status: Verified <!-- Spec Ready | In Progress | In Audit | Verified -->
- Tier: T3 <!-- T2 | T3 -->
- Packages: `packages/contract, packages/ui, apps/web, apps/daemon`
- Out of Scope: `Expo 移动端 apps/mobile 接入（归 Wave 6A）、彻底移除旧 TS apps/daemon 与 @orpc/* 依赖（归 Wave 4A）`

## Acceptance Criteria

- [x] **AC-1（净室 `Apache-2.0` 跨端无 UI `HostConnectionPool` 与 OpenAPI v1 SDK 集成）**：在 `packages/contract/src/hosts/**`（`Apache-2.0`，严格净室编写、零复制 `AGPL-3.0` 代码、零 React/DOM/Node 耦合，兼容 `lib: ["ES2024"]`）实现并导出跨端 `HostConnectionPool`、`HostConnection` 与类型安全的 OpenAPI v1 客户端（基于 `./generated` SDK + Zod v4 校验器）：支持多主机并发保活、切换 `activeHostId` 仅变更焦点级 `pty.output` 订阅而不断开后台主机连接、指数退避重连（`500ms..10s`，上限 6 次）、WebSocket 首帧 `auth` 与 `{ daemonInstanceId, lastSeq }` 增量游标回放、`replay_too_old` / `instance_mismatch` 自动重置游标并通知快照失效、后台挂起心跳并在前台恢复时立即重同步，以及对变更类请求（`system.echo`、`threads.sendMessage`）自动注入 `IdempotencyKey`。
- [x] **AC-2（`apps/web` 切换 `@maltor/contract` OpenAPI v1 连接池与双栈 E2E 零退化）**：`apps/web/src/features/hosts/**` 切换为消费 `@maltor/contract` 的 `HostConnectionPool` 与 OpenAPI v1 客户端（移除 `apps/web` 内置旧 `oRPC` `/rpc` 客户端实现，同步更新 `apps/web/src/mocks/handlers.ts` 至 `/api/v1/*`）；在待 Wave 4 退役的旧 TS `apps/daemon/src/transport/http.ts` 中提供轻量 `/api/v1/system/{health,info,echo}` 过渡路由转发，确保 `pnpm test:e2e:web`（含多主机并发与实例重启回放）及现有 Electron 冒烟套件 100% 绿灯，同时新增针对真实 Rust 回环宿主 `/api/v1/*` + `/ws` 的端到端契约测试。
- [x] **AC-3（平板/触屏 `@media (pointer: coarse)` 44px 触控热区放大且零破坏桌面紧凑密度）**：在 `packages/ui` 核心交互原语（`Button`、`SelectTrigger`、`TabsTrigger`、`Toggle`、`Switch`）与 `globals.css` 中补齐 `@media (pointer: coarse)` / `pointer-coarse:` 触控热区扩展（触控设备可点击热区不小于 `44×44px` / `2.75rem`，输入框字号 `>= 16px` 防自动缩放），同时确保桌面精细指针（`pointer: fine`）下的紧凑控件视觉高度（`24px` / `28px` / `32px`）与 `pnpm test:e2e:design` 零退化。
- [x] **AC-4（5 类失败模式单测与全仓门禁）**：在 `packages/contract/test/hosts/**` 与 `packages/ui` 覆盖畸形服务端帧拒绝、鉴权失败/心跳超时降级、多主机焦点切换重入、`instance_mismatch` / `replay_too_old` 游标恢复、连接池销毁资源零泄漏，以及粗细指针尺寸断言；通过 `pnpm check`、`pnpm spec:check`、`pnpm test:e2e:web` 与 `pnpm test:e2e:design`。

## Verification Evidence

- **AC-1**: Clean-room `Apache-2.0` `packages/contract/src/hosts/{types,client,connection,pool,index}.ts` (`lib: ["ES2024"]`, zero React/DOM/Node deps, `packages/contract/AGENTS.md` = `1293 B`) implements `HostConnectionPool`, `HostConnection`, and Zod-v4-validated OpenAPI v1 `HostApiClient` with auto-injected `IdempotencyKey`, focus-tier `pty.output` toggling, `500ms..10s`×6 backoff, `{ daemonInstanceId, lastSeq }` cursor replay, `replay_too_old` / `instance_mismatch` recovery, and background ping suspension.
- **AC-2**: `apps/web/src/features/hosts/**` switched to `@maltor/contract/hosts` (deleted `rpc.ts` & `connection.ts`, zero `@orpc/*` remaining in `apps/web`, MSW `handlers.ts` migrated across all 16 OpenAPI v1 routes); legacy TS `apps/daemon/src/transport/http.ts` bridges `/api/v1/system/{health,info,echo}`; live Rust `maltord` <-> `@maltor/contract/hosts` parity verified in `packages/contract/test/conformance/generated-parity.test.ts`, and `pnpm test:e2e:web` (`3/3`) + `pnpm test:e2e:electron` (`1/1`) pass.
- **AC-3**: `packages/ui/src/components/ui/{button,select,tabs,toggle,switch}.tsx` and `globals.css` add `pointer-coarse:` `>= 44×44px` (`min-h-11` / `min-w-11`) hit areas (`TabsTrigger` uses `before:` preserving `after:` active indicator) while keeping desktop `pointer: fine` heights (`24px`/`28px`/`32px`) intact; `touch-targets.test.tsx` (`14/14`), `e2e/mobile-shell.spec.ts`, and `e2e/design-system-audit.spec.ts` pass.
- **AC-4**: `packages/contract/test/hosts/pool.test.ts` (`16/16`), `packages/contract/test/conformance/generated-parity.test.ts` (`59/59`), `apps/web/src/features/hosts/connection-pool.test.ts` (`7/7`), `apps/web/src/mocks/handlers.test.ts` (`3/3`), `pnpm check`, `pnpm spec:check`, `pnpm test:e2e:web`, and `pnpm test:e2e:design` all pass.
- **TDD Receipt**:
  1. Seam & failures covered: `@maltor/contract/hosts` + `apps/web` adapter + `packages/ui` coarse-pointer hit boxes + live Rust `maltord` parity covering malformed frames, `auth-expired` (`4001`), multi-host focus switching, `replay_too_old`/`instance_mismatch` cache invalidation, `WKWebView` visibility wake, auto-idempotency replay, and 14-row coarse/fine pointer control table.
  2. Red: `packages/contract/test/hosts/pool.test.ts` (missing `src/hosts`), `apps/daemon/test/integration/http-auth.test.ts` (`404` on `/api/v1/system/health`), `touch-targets.test.tsx` (`14/14` missing `pointer-coarse:*`), and `apps/web` `connection-pool.test.ts` (`pool.getClient` missing) all failed before implementation.
  3. Green: `pnpm check && pnpm spec:check && pnpm test:e2e:web && pnpm test:e2e:design && pnpm test:e2e:electron` passed with 0 errors.
- **Compromises / Uncovered**: None.
