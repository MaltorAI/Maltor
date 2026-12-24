# Documentation Rules (`docs/` & Co-Located Package Docs)

## Information Architecture (Single Source of Truth)

- **Index + Orthogonal Docs**: Every rule, architectural boundary, or policy lives in **one** authoritative document; other files link rather than repeat. Keep evergreen docs macro and durable — **real working code is the source of truth for implementation details** (supported by concise why-comments where invariants are non-obvious).
- **`README.md` vs. `AGENTS.md` Boundary**:
  - `README.md` is for humans: repo root (`README.md` / `README.zh-CN.md`) serves as the public front door, plus thin directory index `README.md` files under `docs/` and `packages/*/docs/`. **Private internal packages (`"private": true`) do not carry package-root `README.md` files** — add one only if a package is prepared for independent external publication.
  - `AGENTS.md` is for AI agents: concise guardrails (Do / Don't) and routing links, never duplicating long architecture prose.

## Source of Truth, Language, and Exempt Directories

- **English is canonical for internal docs**: `docs/`, `packages/<pkg>/docs/`, and `AGENTS.md` are English-only. Root `README.md` and `README.zh-CN.md` are the bilingual public pair.
- **Chinese working docs** live in `specs/` (including `specs/LEDGER.md`, `specs/{FEAT,BUG}-*.md`, and `specs/CAPABILITIES.md`).
- Keep cross-package relative links accurate.
- **Single-language working directories**:
  - `docs/research/` — dated external empirical research cache (first-party CLI probes and protocol/SDK teardowns; peer/competitor comparisons stay strictly in gitignored `docs/research/local/` and are never committed; every file carries probe date and tested versions).
  - `specs/` — local feature ledger (`specs/LEDGER.md`), spec contracts (`specs/{FEAT,BUG}-*.md`), and non-technical Product Capability Map (`specs/CAPABILITIES.md`).

## Code-Doc Sync & Code Review Parity Rule

- Any code change that alters architectural boundaries, runtime policies (`packages/agents/docs/runtime-policies.md`), protocol/driver invariants (`packages/agents/docs/protocol-and-drivers.md`), or ADRs MUST update the canonical English docs in the same PR.
- Code Review MUST verify doc-code parity before merge.

## Writing Style

- Use plain, concrete, concise engineering prose.
- Keep sentences short and prefer structured tables over long paragraphs.
- Never include hype, filler, or unverified benchmarks/versions.

## Directory Layout

| Directory | Purpose |
| --- | --- |
| `docs/architecture/` | System-wide macro topology, multi-host model, and security boundaries |
| `docs/adrs/` | Concise structural tradeoff records |
| `docs/tech-stack/` | Living dependency/tooling baseline |
| `docs/notes/` | Known future maintenance watchlist and upgrade triggers |
| `docs/research/` | Dated external empirical research cache (first-party CLI probes and protocol/SDK teardowns; single-language Chinese-friendly) |
| `packages/agents/docs/` | Co-located macro agent substrate docs & roadmap |
| `packages/ui/docs/` | Co-located UI theme, code/diff/terminal palette, and transient `themeStore` architecture docs |
