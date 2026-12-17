# Documentation Rules (`docs/`)

## Source of Truth and Translations

- **English (`docs/`) is canonical**. All architecture, tech-stack, ACP, note, ADR, and pattern documents live under `docs/` in English.
- **Chinese (`docs/zh/`) is a 1:1 mirror**. Keep file paths, headings, code blocks, tables, and relative links synchronized when updating English docs.
- Agents should read `docs/` (English) by default and ignore `docs/zh/` unless updating translations.
- Do not add per-file cross-language mirror links inside `docs/` or `docs/zh/`; `docs/zh/` mirrors the same relative paths automatically.
- Working feature ledgers and short specs live at top-level `specs/` (`specs/LEDGER.md` + flat `specs/{FEAT,BUG}-*.md`), outside `docs/`, and do **not** require `zh/` mirrors.

## Writing Style

- Use plain, concrete, concise engineering prose.
- Keep sentences short and prefer structured tables over long paragraphs.
- Never include hype, filler, or unverified benchmarks/versions.

## Directory Layout

| Directory | Purpose |
| --- | --- |
| `docs/architecture/` | System topology, multi-host model, package boundaries, security |
| `docs/tech-stack/` | Living reference baseline for dependencies and tooling |
| `docs/acp/` | ACP engineering guide and 11-CLI capability matrix |
| `docs/notes/` | Platform caveats, packaging quirks, and upgrade triggers |
| `docs/adrs/` | Numbered Architectural Decision Records |
| `docs/patterns/` | Short verified code patterns for scaffolding and maintenance |
