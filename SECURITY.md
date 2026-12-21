# Security policy

## Reporting a vulnerability

Please report security problems in Pinlock privately, not in a public issue or pull request.

- **Email:** aditigupta3175@gmail.com, with "Pinlock security" in the subject.
- **GitHub:** once this repository is public, you can also use [private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability) (Security tab → "Report a vulnerability").

Include what you found, the affected component and version or commit, and steps or a test that shows it. A failing Rust or TypeScript test is the most useful form.

## Scope

In scope:

| Component | Where | Examples |
|---|---|---|
| Pinlock library (Rust) | `contracts/pinlock` | a changed dependency that `require` / `require_all` / `require_pinned` accepts; a re-pin or unpin that skips the delay or governance; a storage or TTL problem that makes pins disappear or fail open |
| Pinlock Scan (TypeScript, CLI and site) | `packages/core`, `apps/web` | a power or signer reported wrongly as proven; a pin plan that gives wrong pin values; a baseline diff that misses a change it claims to cover |
| Pinlock check (GitHub Action) | `.github/actions/pinlock-check` | the job passing when the plan differs from the baseline; the action running anything beyond read-only RPC calls |

Out of scope:

- `contracts/vault-demo` and `contracts/fixtures`: examples and test fixtures, unsafe on purpose in places (for example the `dep` fixture's `upgrade` has no auth). Never deploy them.
- `integrations/blend-v2`: a demonstration fork of Blend v2. Report problems in Blend's own code to Blend.
- The testnet demo contracts: they are left in failing states on purpose (see `proofs/testnet.json`).
- Trust models of assets or protocols that Scan shows (for example an admin held by 1 on-chain key). Those are findings about other projects; report them to the issuer. A report that Scan shows such a model wrongly is in scope.
- The limits Pinlock already states (README, `docs/INTEGRATE.md`): for example that on-chain pins don't see role changes or a setter re-point.

## What to expect

Pinlock is maintained by one person. It is version 0.1, not audited, and proven on testnet only: no mainnet deployment uses it.

- Acknowledgement of your report within 7 days.
- An assessment, and a fix or a stated limit, as soon as practical after that. We'll keep you informed and agree a disclosure date with you, normally after a fix is released.
- Credit in the release notes if you want it.

There is no paid reward program.

## Supported versions

Only the latest release (0.1.x) and the `main` branch get fixes.
