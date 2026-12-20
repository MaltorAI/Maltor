# ADR 001：Monorepo 包边界

- **状态**：已接受

## 背景

Maltor 同时包含可部署应用壳（`apps/*`）与共享无状态能力包（`packages/*`）。缺少清晰边界时，monorepo 要么退化为把 Node/原生依赖泄漏到客户端构建的耦合单体，要么碎片化为几十个业务域包、拖慢跨层迭代。

## 决策

1. **应用壳与有界能力包分层**：可部署运行时与 UI 留在 `apps/*`（`@maltor/daemon`、`@maltor/web`、`@maltor/desktop`），可复用无状态基础设施留在 `packages/*`（`@maltor/contract`、`@maltor/process`、`@maltor/agents`）。业务域保持就近垂直切片，绝不拆成 npm 包（拒绝按业务域细粒度拆包）。
2. **解耦不变量（由 `oxlint.config.ts` 强制执行）**：
   - 禁止跨应用导入；客户端壳（`@maltor/web`、`@maltor/desktop`）仅依赖 `@maltor/contract`。
   - 能力包之间平行解耦、零依赖边（拒绝 `@maltor/agents` 直接依赖 `@maltor/contract` 或 `@maltor/process`）；由 `@maltor/daemon` 注入 `ProcessSpawner` 并在边界转换底座事件。
   - `@maltor/process` 仅用 Node 内置模块；`@maltor/agents` 严格无状态（零 `node-pty`、零 SQLite、零硬编码主目录路径）。
3. **Daemon 分层**：分离装配接线、业务模块（只依赖端口而非具体适配器或兄弟模块私有实现）与基础设施适配器；精确路径白名单交由 `oxlint.config.ts` 机械化校验。
4. **精简工具链**：使用 `pnpm` workspaces（`catalog:` 锁定）与单一根目录 `pnpm check` 门禁（拒绝 Turborepo、Nx 与 Makefile）。

## 影响

- 在编译期与 lint 期清晰隔离契约、进程监督、无状态驱动与有状态编排，避免业务域拆包膨胀。
- 垂直业务切片迭代顺畅，内部目录重构无需频繁重写架构文档。

## 重新评估的触发条件

- 仅当某项无状态能力在 `@maltor/daemon` 之外被证实具备独立隔离或跨运行时复用需求（或 `@maltor/web` 之外出现第二个独立前端）时，才在 `packages/*` 下新增包。
- 仅当跨包构建/测试扇出超出 `pnpm` 执行预算时，才引入专用任务运行器。
