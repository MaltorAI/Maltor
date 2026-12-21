# ADR 001：Monorepo 包边界

- **状态**：已接受

## 背景

Maltor 同时包含可部署应用壳（`apps/*`）与共享无状态能力包（`packages/*`）。缺少清晰边界时，monorepo 要么退化为把 Node/原生依赖泄漏到客户端构建的耦合单体，要么碎片化为几十个业务域包、拖慢跨层迭代。

## 决策

1. **应用壳与有界能力包分层**：可运行/可部署应用壳留在 `apps/*`（如 `@maltor/daemon`、`@maltor/web`、`@maltor/desktop` 及内部 UI 工作台 `@maltor/design-system`），无状态、领域无关的共享能力留在 `packages/*`（`@maltor/contract`、`@maltor/process`、`@maltor/agents`、`@maltor/ui`）。业务域保持就近垂直切片留在 `apps/*` 内，绝不拆成 npm 包（拒绝按业务域细粒度拆包）。
2. **解耦不变量（精确白名单由 `oxlint.config.ts` 机械化强制执行）**：
   - **禁止跨应用导入**：`apps/*` 之间绝不互相导入。客户端/UI 应用仅可依赖客户端安全的共享 `packages/*`（如契约 Schema 或无状态纯展示 UI 原语/块），绝不依赖 Node/原生运行时包（`@maltor/process`、`@maltor/agents`）。
   - **能力包平行解耦**：`packages/*` 之间保持**零依赖边**（例如 `@maltor/agents` 与 `@maltor/ui` 均不得依赖 `@maltor/contract` 或任何兄弟能力包）；仅由消费侧 `apps/*` 在自身装配边界接线（`@maltor/daemon` 注入 `ProcessSpawner` 并转换底座事件；UI 应用将业务状态与 i18n 绑定到 `@maltor/ui` 的 Props）。
   - **运行时隔离**：`@maltor/process` 仅用 Node 内置模块；`@maltor/agents` 严格无状态（零 `node-pty`、零 SQLite、零硬编码主目录路径）；`@maltor/ui` 严格纯展示（零工作区依赖、零 Node/Electron/状态库/路由/i18n 运行时耦合）。
3. **Daemon 分层**：分离装配接线、业务模块（只依赖端口而非具体适配器或兄弟模块私有实现）与基础设施适配器；精确的包级与路径级白名单交由 `oxlint.config.ts`（唯一可执行事实源）机械化校验。
4. **精简工具链**：使用 `pnpm` workspaces（`catalog:` 锁定）与单一根目录 `pnpm check` 门禁（拒绝 Turborepo、Nx 与 Makefile）。

## 影响

- 在编译期与 lint 期清晰隔离契约、进程监督、无状态驱动与有状态编排，避免业务域拆包膨胀。
- 垂直业务切片迭代顺畅，内部目录重构无需频繁重写架构文档。

## 重新评估的触发条件

- 仅当某项无状态能力在 `@maltor/daemon` 之外被证实具备独立隔离或跨运行时复用需求（或 `@maltor/web` 之外出现第二个独立前端）时，才在 `packages/*` 下新增包。
- 仅当跨包构建/测试扇出超出 `pnpm` 执行预算时，才引入专用任务运行器。
