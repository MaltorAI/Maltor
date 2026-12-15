# ADR 001：4 包 Monorepo 与 Daemon 内部边界

- **状态**：已接受

## 背景

Maltor 需要在 Node daemon、React Web/Mobile UI 和 Electron 桌面壳之间共享一层契约。过早拆成 10–15 个细粒度工作区包，会在初始接口稳定之前引入大量 tsconfig project-reference 维护、发布/打包开销和跨包样板代码。

## 决策

1. **保留 4 个工作区包**：
   - `packages/contract`（`@maltor/contract`）
   - `apps/daemon`（`@maltor/daemon`）
   - `apps/web`（`@maltor/web`）
   - `apps/desktop`（`@maltor/desktop`）
2. **强制执行严格的包边界**：`apps/*` 只能依赖 `packages/contract`；通过 `oxlint` 规则禁止跨应用导入。
3. **在 `apps/daemon/src/` 内部强制边界**：
   - 按领域拆分 `compose/` 下的装配代码（不设单一巨石 `compose.ts`）。
   - `features/` 只依赖端口/接口，绝不导入具体的 `infrastructure/` 适配器或其他 feature 的内部实现。
4. **不用 Turborepo、Nx 或 Makefile**：使用 `pnpm` workspaces（`catalog:` 版本锁定）和根目录单一的 `pnpm check` 脚本。

## 影响

- 只有一个共享契约边界、零跨应用耦合，初始迭代更快。
- `apps/daemon` 内部接缝清晰，后续无需重写 feature 逻辑即可提取包。

## 重新评估的触发条件

- 如果第二个独立运行时（`apps/daemon` 之外）需要嵌入 Maltor 的 ACP driver 池，则提取 `packages/acp`。
- 如果第二个独立前端应用（`apps/web` 之外）需要复用 Maltor 的设计系统组件，则提取 `packages/ui`。
- 只有当跨包的构建/测试扇出超出单机 `pnpm` 执行预算时，才引入任务运行器（如 Turborepo）。
