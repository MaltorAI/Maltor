CREATE TABLE managed_processes (
    spawn_token TEXT PRIMARY KEY,
    pid INTEGER NOT NULL,
    pgid INTEGER,
    executable TEXT NOT NULL,
    started_at_unix_ms INTEGER NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX idx_managed_processes_pid ON managed_processes(pid);
