# Drizzle on `node:sqlite`

## When to use

- Opening, migrating, or querying the daemon SQLite database in `apps/daemon/src/infrastructure/sqlite/`.
- Adding a Drizzle table schema or generating migrations with `drizzle-kit`.
- Mapping SQLite failures into `DomainErrorEnvelope` values.

## Verified pattern

Open the handle with a busy timeout, then apply the four required pragmas:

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

Always pass the client explicitly: `drizzle({ client: db })`. Calling `drizzle(db)` in Drizzle `1.0.0-rc.6` treats the handle as a connection string and silently opens `:memory:`, so writes vanish on restart.

Back up an existing file before applying pending migrations:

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

In `1.0.0-rc.6`, applied migrations are tracked by name through `PRAGMA table_info(__drizzle_migrations)`, not by hash or timestamp:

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

Resolve the migrations folder from `import.meta.dirname`, checking `drizzle`, `../drizzle`, and up to four parent steps, so source and bundled `dist/` layouts both work.

Drizzle wraps driver failures, so unwrap `cause` before matching SQLite codes:

```ts
import { DrizzleQueryError } from "drizzle-orm";

let current: unknown = err;
if (current instanceof DrizzleQueryError && current.cause !== undefined) {
  current = current.cause;
}
```

Then classify `SQLITE_CONSTRAINT*` as `CONFLICT` and `SQLITE_BUSY` / `SQLITE_LOCKED` as retryable `DAEMON_UNAVAILABLE`.

## Pitfalls to avoid

- Do not call `drizzle(db)` positionally; see the `:memory:` failure above.
- Do not skip `WAL`, `NORMAL`, `busy_timeout`, or `foreign_keys`; concurrent daemons and tests depend on them.
- Do not compare `__drizzle_migrations` by row count alone; rc.6 stores names.
- Do not build paths with `process.cwd()`; it changes between dev, tests, and packaged `dist/`.
- Do not match SQLite error text on `DrizzleQueryError.message`; the driver code sits in `.cause`.
