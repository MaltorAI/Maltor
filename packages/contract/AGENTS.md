# `packages/contract` (`@maltor/contract`)

## Role

Shared contract layer: Zod v4 schemas, `@orpc/contract` RPC definitions, multiplexed WebSocket event envelopes, canonical IDs, error codes, and desktop bridge types (`window.__MALTOR_DESKTOP__`).

## Forbidden Imports

- Any file under `apps/*` (`@maltor/daemon`, `@maltor/web`, `@maltor/desktop`)
- `node:*` runtime APIs
- `electron`, `drizzle-orm*`, `node-pty`

## References

- [Architecture Overview](../../docs/architecture/overview.md)
- [Tech Stack Baseline](../../docs/tech-stack/README.md)
- [Dependencies & Caveats](../../docs/notes/dependencies-and-caveats.md)
