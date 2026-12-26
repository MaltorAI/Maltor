# `packages/agents` (Target: `crates/agents`)

Stateless multi-driver agent substrate (`AgentDriver`, `AgentConnection`, `AgentSession`, `CanonicalAgentEvent`) unifying ACP v1 and selective native CLI drivers (`native-pi`, `native-claude`, `native-codex`). _(Legacy TS `@maltor/agents` migrates to Rust `crates/agents` in Waves 1–4.)_

## Hard Rules

1. **Parallel & stateless**: Zero imports from `contract`, `process`, `apps/*`, PTY, or SQLite; zero hardcoded `~/.maltor/` paths (preserve literal symlink paths where macOS Keychain requires them).
2. **Injected `ProcessSpawner` only**: Never spawn OS child processes directly (`shell: false` enforced by spawner).
3. **ACP quarantine & framing**: Confine raw ACP SDK types strictly inside the ACP driver; advertise `clientCapabilities: {}` (`fs`/`terminal` disabled); split stdio strictly on raw `\n` bytes (`JsonLineFramer`, never Node `readline`) with unified `redactSecrets()` across wire traces and the 4 KB `stderr` ring buffer.
4. **Doc-code sync**: Update [`packages/agents/docs/`](./docs/README.md) in the same PR when driver contracts or policy thresholds change.
