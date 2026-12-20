# Integrations

## `blend-v2/`: a fork of Blend v2 with Pinlock guarding the oracle

- **Source:** [blend-capital/blend-contracts-v2](https://github.com/blend-capital/blend-contracts-v2) at commit `0bf9b74d22affa230554c0422d29936011c61e75` (2026-10-26).
- **License:** MIT, Copyright Script3 Ltd. Their `LICENSE` is kept unchanged in `blend-v2/LICENSE`, and their README, audits and attribution are kept as they are.
- **Not affiliated:** Blend does not use or endorse Pinlock. This fork exists only to show what integrating Pinlock into a real protocol takes. It makes no findings about Blend.

The fork is three separate commits, so each diff can be read on its own:

1. **upstream verbatim:** the 117 tracked files of that commit, unchanged (`git archive`).
2. **SDK bump:** soroban-sdk 22.0.7 → 30. Contract logic unchanged; tests updated only for SDK API changes (see `docs/CLAIMS.md`, Blend rows, for exact line counts and the full list of mechanical edits).
3. **Pinlock integration:** pins the pool's oracle and guards its price loads, with a new test demoing warn and enforce.
