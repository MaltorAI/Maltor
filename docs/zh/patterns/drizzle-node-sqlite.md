# 基于 `node:sqlite` 的 Drizzle

## 何时使用

- 在 `apps/daemon/src/infrastructure/sqlite/` 中打开、迁移或查询 daemon 的 SQLite 数据库。
- 新增 Drizzle 表 schema，或用 `drizzle-kit` 生成迁移。
- 把 SQLite 失败映射为 `DomainErrorEnvelope`。

## 经核实的模式

带 busy timeout 打开句柄，然后执行四个必需的 pragma：

```ts
import fs from "node:fs";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

import { drizzle } from "drizzle-orm/node-sqlite";

export const openSqliteDatabase = (dbPath: string) => {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  }

  const db = new DatabaseSync(dbPath, { timeout: 5000 });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");

  const drizzleDb = drizzle({ client: db });
  return { db, drizzleDb, dbPath };
};
```

始终显式传入 client：`drizzle({ client: db })`。在 Drizzle `1.0.0-rc.6` 中以位置参数调用 `drizzle(db)` 会把句柄当作连接字符串并静默打开 `:memory:`，导致重启后写入全部丢失。

在应用待执行迁移之前，先备份已有数据库文件：

```ts
const isPending = hasPendingMigrations(db, migrationsFolder);
if (isPending && dbExistedBeforeOpen && dbPath !== ":memory:") {
  const backupPath = path.join(
    backupsDir,
    `maltor-pre-migrate-${stamp}-${unique}.sqlite`
  );
  await backupDatabase(db, backupPath); // wraps node:sqlite backup(db, destPath)
}
migrate(drizzleDb, { migrationsFolder });
```

在 `1.0.0-rc.6` 中，已执行迁移通过 `PRAGMA table_info(__drizzle_migrations)` 按名称识别，而不是哈希或时间戳：

```ts
const columns = db.prepare("PRAGMA table_info(__drizzle_migrations)").all() as {
  name?: string;
}[];
if (columns.length === 0 || !columns.some((c) => c.name === "name"))
  return null; // fresh DB
const rows = db.prepare("SELECT name FROM __drizzle_migrations").all() as {
  name?: unknown;
}[];
const appliedNames = new Set(
  rows.flatMap((r) => (typeof r.name === "string" ? [r.name] : []))
);
```

用 `import.meta.dirname` 解析迁移目录，依次检查 `drizzle`、`../drizzle` 直到上溯四级父目录，让源码运行与打包后的 `dist/` 布局都能工作。

Drizzle 会包装驱动层错误，因此匹配 SQLite 错误码之前先解包 `cause`：

```ts
import { DrizzleQueryError } from "drizzle-orm";

let current: unknown = err;
if (current instanceof DrizzleQueryError && current.cause !== undefined) {
  current = current.cause;
}
```

然后判定 `SQLITE_CONSTRAINT*` 为 `CONFLICT`，`SQLITE_BUSY` / `SQLITE_LOCKED` 为可重试的 `DAEMON_UNAVAILABLE`。

## 要避免的坑

- 不要以位置参数调用 `drizzle(db)`；参见上面的 `:memory:` 问题。
- 不要省略 `WAL`、`NORMAL`、`busy_timeout` 或 `foreign_keys`；并发 daemon 与测试依赖这些设置。
- 不要只按行数比对 `__drizzle_migrations`；rc.6 存储的是名称。
- 不要用 `process.cwd()` 拼接路径；它在开发、测试和打包后的 `dist/` 之间会变化。
- 不要在 `DrizzleQueryError.message` 上匹配 SQLite 错误文本；驱动错误码位于 `.cause`。
