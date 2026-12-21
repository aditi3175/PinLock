# Integrations

## `blend-v2/`: a fork of Blend v2 at `0bf9b74d22` with Pinlock guarding the oracle

- **Source:** [blend-capital/blend-contracts-v2](https://github.com/blend-capital/blend-contracts-v2) at commit `0bf9b74d22affa230554c0422d29936011c61e75` (2026-10-26).
- **Same code as Blend's mainnet deployments:** Same contract code as Blend's v2.0.0 release, whose Wasm Blend's v2 and v2.1 mainnet deployments run: no contract or test file changed between tag `v2.0.0` and `0bf9b74d22`, and both deployments' Backstop, Pool Factory and the pool Wasm their factories deploy have the release Wasm's exact hashes (read-only check: `npm run blend:mainnet -- --check`; v2.1 differs on-chain only in its Backstop's BLND:USDC pool). Details: `proofs/blend-v2-mainnet.json`.
- **License, as upstream states it:** the repo's `LICENSE` file is the MIT License, "Copyright (c) 2026 Blend". Their crate manifests (`pool`, `backstop`, `pool-factory`, `test-suites`, the mocks) declare `license = "AGPL-3.0"`. `LICENSE`, README, audits and attribution are kept as they are. The vendored crates declare MIT.
- **Our license doesn't apply here:** Pinlock's Apache-2.0 license covers our own code only. `integrations/blend-v2` stays under Blend's own terms: its `LICENSE` file says MIT, while its crate metadata says AGPL-3.0, so we treat the whole folder, including the Pinlock lines we added in it, as available under the stricter of those terms (AGPL-3.0). Both notices are kept unchanged and nothing is relicensed. No file in this folder carries an Apache-2.0 header or a Pinlock copyright line.
- **Not affiliated:** Blend does not use or endorse Pinlock. This fork exists only to show what integrating Pinlock into a real protocol takes. It makes no findings about Blend.

The fork is three separate commits, so each diff can be read on its own:

1. **upstream verbatim:** the 117 tracked files of that commit, unchanged (`git archive`).
2. **SDK bump** (commit `125938e`): soroban-sdk 22.0.7 → 30. **Contract logic unchanged; tests and one test mock updated only for SDK API changes (+441/−396 lines across 41 files, including build config; no assertions changed); 481/481 pass**, the same as upstream (481/481 on SDK 22). The list of mechanical edits and the exact counts are in `docs/CLAIMS.md`, rows B1–B4. Vendored dependencies are counted separately: 4 MIT crates with only their soroban-sdk line changed, plus a 12-line `moderc3156` interface shim (one trait with one function) (35 files, +2,894); `Cargo.lock` +776/−195.

   Re-run: `npm run test:blend` (add `-- --docker` on Windows). It is not part of `npm run verify` or CI: it needs Rust 1.91 and takes about 25 minutes. The last full result is in `proofs/blend-v2-tests.json`.
3. **Pinlock integration** (commit `2ca59af`): **+92 lines in the pool, +197 lines of new tests, no upstream line changed; the same 481 pass, plus 4 new tests: 485/485.**
   - `pool/src/contract/oracle_pin.rs` (new): `PoolPinlockClient`, opt-in. `pinlock_init` (pool admin only; the admin becomes Pinlock governance), `pinlock_pin_oracle` (enforce or warn), `pinlock_set_enforce`, `pinlock_queue_warn`, `pinlock_queue_observed`, `pinlock_oracle_pin`.
   - `pool/src/pool/pool.rs`: before a `Pool`'s first oracle call (`load_price` / `load_price_decimals`), `pinlock::require(oracle)`. A pool that never opted in skips it.
   - `test-suites/tests/test_pinlock_oracle.rs`: on the real pool Wasm, enforce refuses a borrow after the oracle's code changes (`#7007`) until a delayed re-pin; warn lets it through with one `PinlockMismatch` event, and `set_enforce` refuses at once; without opting in, nothing changes; only the admin can opt in.
   - Cost, the same borrow before and after pinning: +158,999 CPU instructions (+3.0%), +1 ledger read, +112 stroops (SDK fee estimate). Pool Wasm 50,624 → 65,193 bytes (testnet limit 131,072). Details: `proofs/blend-v2-pinlock-cost.json`.
