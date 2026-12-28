# Security Policy

## Supported Versions

Security fixes are applied to the latest release on the `main` branch.

| Version                      | Supported |
| ---------------------------- | --------- |
| Latest `v*` release / `main` | Yes       |
| Older releases               | No        |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

Instead, report them privately using GitHub's built-in **Private Vulnerability Reporting**:

- Open [Security Advisories](https://github.com/MaltorAI/Maltor/security/advisories/new) and submit a private report.

Include as much of the following as possible:

- Affected component (`maltord`, `apps/desktop` Electron shell, `packages/contract`, `apps/web`, or CI/release scripts)
- Maltor version (`maltord --version` or app version) and OS / architecture
- Clear reproduction steps or proof of concept
- Potential impact (e.g., loopback `Origin`/`Host` bypass, IPC sandbox escape, secret leakage, path traversal, process-tree escape)

## Response Expectations

- Acknowledgement: within 72 hours.
- Triage and remediation plan: shared privately on the advisory thread.
- Coordinated disclosure: a fix and advisory will be published together once validated.
