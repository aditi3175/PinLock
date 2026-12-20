# Integrations

## `blend-v2/`: a fork of Blend v2 with Pinlock guarding the oracle

- **Source:** [blend-capital/blend-contracts-v2](https://github.com/blend-capital/blend-contracts-v2) at commit `0bf9b74d22affa230554c0422d29936011c61e75` (2026-10-26).
- **License, as upstream states it:** the repo's `LICENSE` file is the MIT License, "Copyright (c) 2026 Blend". Their crate manifests (`pool`, `backstop`, `pool-factory`, `test-suites`, the mocks) declare `license = "AGPL-3.0"`. We keep both unchanged and don't decide between them. `LICENSE`, README, audits and attribution are kept as they are. The vendored crates declare MIT.
- **Not affiliated:** Blend does not use or endorse Pinlock. This fork exists only to show what integrating Pinlock into a real protocol takes. It makes no findings about Blend.

The fork is three separate commits, so each diff can be read on its own:

1. **upstream verbatim:** the 117 tracked files of that commit, unchanged (`git archive`).
2. **SDK bump** (commit `125938e`): soroban-sdk 22.0.7 → 30. **Contract logic unchanged; tests and one test mock updated only for SDK API changes (+441/−396 lines across 41 files, including build config; no assertions changed); 481/481 pass**, the same as upstream (481/481 on SDK 22). The list of mechanical edits and the exact counts are in `docs/CLAIMS.md`, rows B1–B4. Vendored dependencies are counted separately: 4 MIT crates with only their soroban-sdk line changed, plus a 12-line `moderc3156` interface shim (one trait with one function) (35 files, +2,894); `Cargo.lock` +776/−195.

   Re-run: `npm run test:blend` (add `-- --docker` on Windows). It is not part of `npm run verify` or CI: it needs Rust 1.91 and takes about 25 minutes. The last full result is in `proofs/blend-v2-tests.json`.
3. **Pinlock integration:** pins the pool's oracle and guards its price loads, with a new test demoing warn and enforce.
