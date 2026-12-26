# Pinlock

[![verify](https://github.com/aditi3175/PinLock/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/aditi3175/PinLock/actions/workflows/verify.yml)

**Live site: https://pinlock-peach.vercel.app**

**Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review.**

**How:** the Pinlock library pins the contracts your contract calls, and the ones they call (by code hash, or a SAC's admin and admin code), and refuses on-chain when one changes, until governance re-pins after a fixed delay.

Pinlock Scan is the companion tool: it shows who can change a Stellar asset or contract, proven by simulation, and plans which dependencies to pin.

- **Pinlock library** (`contracts/pinlock`, Rust, Soroban SDK 30): a contract pins the dependencies it calls (Wasm code hash, or a SAC's admin and admin code) and refuses to call one that changed, until governance re-pins it after a fixed delay.
- **Pinlock Scan** (companion tool, `packages/core`, TypeScript): follows an asset from its issuer to its asset contract (SAC), the admin contract behind it and the roles inside. It proves by simulation (recording auth, nothing signed or sent) who must sign each sensitive call, and counts the on-chain keys each takes.
- **Testnet demo** (`contracts/vault-demo`): a vault that pins its token and oracle. The permanent instance `CBU5QYJLMV6IBL4UV7UNWX5VS2JIY25XYODGW57ZDVLABRCBN2YPBY5V` had its oracle upgraded after pinning and refuses deposits with `#7007 CodeChanged`. See `proofs/testnet.json` and the site's `/demo` page.
- **Deep dependencies** (A → B → C): if your contract calls B and B calls C, an upgrade of C changes your call even though B's code didn't change. Scan's pin plan follows contract addresses through each dependency's storage (up to 4 levels) and lists C as an *indirect* pin; the library's `require_pinned` checks every pin before the call. Testnet instance `CALCXELELS46QW7LATCZJAZSTWKDHOXFYYGHY7VSHXKPWNS6YAX42PP5`: its oracle can't be upgraded, but the contract the oracle reads from was upgraded after pinning; `check(oracle)` passes, and deposits are refused with `#7007`.
  Limits: only instance storage is read, so dependencies passed as call arguments or computed at runtime are missed. An address in storage may never be called, so pinning it only adds cost. A middle contract that switches its child with a setter (no code change) isn't seen by on-chain pins: every pin still matches. The baseline check catches it off-chain: it records the contract addresses each contract in the tree stores and fails when one changes, but only when it runs. Scan also flags `set_*`/`update_*` functions. A whole 3-pin deposit on testnet declared a 2.2M CPU-instruction limit (the transaction limit is 100M); see ARCHITECTURE.md.

- **Real-protocol integration** (`integrations/blend-v2`): **Fork of Blend v2 at `0bf9b74d22`: SDK bump** (contract logic unchanged; tests and one test mock updated only for SDK API changes, +441/−396 lines; 481/481 pass) **+ Pinlock integration** (+127 lines in the pool, +334 lines of new tests, no upstream line changed; the same 481 Blend tests pass unchanged, plus 7 new Pinlock tests). A pool that opts in pins its oracle. A changed oracle then refuses new risk (new borrows, collateral withdrawals by users with debt: `#7007`) until a delayed re-pin, but never halts health checks or liquidations: those go on and emit a `PinlockMismatch` event. For a lending protocol, halting liquidations would itself put the pool at risk. Measured on the same borrow: +3.0% CPU instructions, one more ledger read, +111 stroops (SDK fee estimate); pool Wasm +29.7%. A demonstration in our repo, not deployed; Blend does not use or endorse Pinlock. Details: [integrations/README.md](integrations/README.md).

## Why this is new on Soroban

| | Evidence ([docs/CLAIMS.md](docs/CLAIMS.md)) |
|---|---|
| **Asset contracts have no Wasm to hash.** A Stellar Asset Contract is built into the network, so a code-hash pin (the EVM `EXTCODEHASH` approach) can't see its admin change. Pinlock pins the SAC's admin address and the admin's own code. | L3, L4 |
| **Deep dependencies fail closed.** If you pin C, a change of C is refused even though B's own check passes. | L6, T3 |
| **Who must sign is proven, not guessed.** Scan simulates each sensitive call with recording auth, so the network names who must sign; functions it didn't simulate are listed as not checked. | S1, S9 |
| **Each layer for what it can see.** On-chain pins refuse changed code in the same transaction; a CI baseline check catches storage re-points (a middle contract switching its child) when it runs, which pins can't see. | L30, T15, T16 |

Prior art: EVM contracts pin code with `EXTCODEHASH` allowlists. Monitoring services (e.g. OpenZeppelin Monitor / Defender, Forta) alert on upgrades and admin changes; Pinlock refuses on-chain, in the same transaction. Stellar Registry records what a contract is, by name and version, and Pinlock can pin by it. Explorers such as stellar.expert show a contract's code hash and admin, but nothing refuses a call when they change.

## Who it's for

- **Protocol teams: the library.** Pin what your contract calls and guard the calls that open risk. Example: the Blend v2 fork (`integrations/blend-v2`), where a changed oracle refuses new borrows but never halts liquidations. Guide: [docs/INTEGRATE.md](docs/INTEGRATE.md).
- **Curators and risk teams: Pinlock Scan and the pinlock-check Action.** No integration needed. Run Scan before listing an asset or protocol (who can change it, proven by simulation), and the Action against a committed baseline in a scheduled CI job, so a change fails a job instead of going unnoticed.

> **For security reviewers**
> - **Trusted:** your contract's governance address (it re-pins, retires and switches modes, each only after a fixed delay of at least 1 hour), and the network itself (`Address::executable()`, a SAC's `admin()`). Pinlock gives users a notice period; it doesn't make governance trustworthy.
> - **Refused on-chain, in the same transaction:** a pinned dependency whose Wasm code changed (`#7007`); a SAC whose admin (`#7008`) or admin's code (`#7009`) changed; a missing dependency (`#7005`); a queued re-pin before its delay ends (`#7010`). With `require_pinned`, the same for every indirect dependency you pinned; an empty pinned set fails closed (`#7003`).
> - **Only detected, off-chain, when it runs:** a middle contract re-pointed by a setter, role holders inside admin contracts, signer changes on admin accounts (the Pinlock check Action against a committed baseline; Scan shows who must sign each power it simulates).
> - **Not covered:** behaviour changes through a dependency's own storage (prices, parameters); dependencies passed as call arguments or computed at runtime; funds your contract already holds (freeze, clawback); your own contract's upgrades (next paragraph); replacing the governance address (use a multisig or DAO).
> - **How it's tested:** a test per accept/refuse rule plus a state-machine property test (24,000 random steps per run over code and SAC pins, against a model; planted bugs are caught), 91 library tests in all; vault-demo on real Wasm (25 tests); on-chain refusals as failed testnet transactions, archived and re-checkable with `npm run verify:live`; a real lending pool (the Blend v2 fork: its 481 tests unchanged, plus 7 Pinlock tests). Every claim points to its evidence in [docs/CLAIMS.md](docs/CLAIMS.md).

**Not covered: your own contract's upgrades.** Pinlock pins the contracts yours calls. The guards and the delay live in your contract, so whoever can upgrade it can remove them in one upgrade. If your contract is upgradeable, put that upgrade behind a timelock at least as long as Pinlock's delay; see [INTEGRATE, Limits](docs/INTEGRATE.md#9-limits).

"1 on-chain key" means one signature is enough on-chain. It says nothing about how that key is held, and may be by design. On-chain key counts don't show off-chain controls: how a key is held, internal approvals, monitoring and policies aren't visible on-chain.

**On mainnet (read-only, 3 major DeFi protocols, 2026-12-20, combined counts only):** at least 45 dependency contracts. 35 of the 44 pinnable ones (80%) are indirect, the trees go 4 levels deep, and the only 2 Wasm dependencies with an upgrade-style function are both indirect. Pinning only what you call directly would miss them. Details: [docs/SUBMISSION.md](docs/SUBMISSION.md#checked-against-mainnet-protocols).

**Every claim points to its evidence:** [docs/CLAIMS.md](docs/CLAIMS.md) maps each public claim to a test, a testnet transaction, a measured number or a source, and `npm run verify` checks that each piece exists and says what the claim says.

**Integrating it:** [docs/INTEGRATE.md](docs/INTEGRATE.md) walks through adding Pinlock to a protocol (dependency, init, pinning, guarding calls, re-pins, error codes, cost, limits), using vault-demo as the example.

## Run it

**For judges (read-only, no keys, nothing is signed or sent):**

```sh
npm ci
npm run verify                       # contract tests, typecheck, Scan tests, claims ledger (~2 min after the first build)
npm run verify:live                  # re-read the testnet transactions and re-run the live refusals as simulations (~2 min)
npm run scan -- USDY                 # power table for an asset (mainnet, read-only; or CODE:ISSUER)
npm run scan -- --pins --testnet CALCXELELS46QW7LATCZJAZSTWKDHOXFYYGHY7VSHXKPWNS6YAX42PP5   # pin plan of the deep-dependency vault
npm run scan -- --pins --testnet --baseline .github/pinlock/repoint-demo.json CCGPR6W7OF2ISJCXX4OFA4APWI2DCWFUTJVSAEH634C4QP5ILJP5PAOL   # exits 1: the relay was re-pointed after the baseline
npm run web                          # the site, locally
```

`verify:live` marks a row `ok~` when it is confirmed only in part: the transaction is older than RPC's ~7-day window, so Horizon confirms it succeeded or failed, and its error code and events come from `proofs/tx-archive.json`. The live checks re-prove each refusal by simulation at any time.

**If testnet was reset** (SDF resets it from time to time, which erases every contract and transaction): `verify:live` then fails with "not on testnet any more (reset?)" and shows each archived result instead. The evidence that remains is `proofs/tx-archive.json` (each transaction's own result, error code and events), `proofs/testnet.json` (hashes, ledgers and which commit built each vault) and the offline tests. To re-create the demos on the new testnet: `npm run deploy:testnet` / `deploy:testnet:deep` / `deploy:testnet:repoint` (maintainer, signs testnet transactions).

From a ZIP download (no git history), `npm run verify` skips the evidence that needs history (commits, diffs) and says so; clone the repo to check those too. Contracts need Rust with the `wasm32v1-none` target and `stellar-cli`.

`npm run verify` is for everyone and needs no private files. `npm run check:issuers` (the issuer-name check) runs in CI and before every deploy; it needs the private list of issuers not yet named (the `UNPUBLISHED_ISSUERS` secret in CI, `outreach/private/unpublished-issuers.json` locally) and fails without it.

**Maintainer (signs and sends testnet transactions, or deploys; needs keys):**

```sh
npm run extend:ttl                   # keep the testnet demo entries alive
npm run deploy:testnet:deep          # deploy a new deep-dependency demo instance
npm run deploy:testnet:repoint       # the re-point demo (setup / change phases)
npm run scan -- --pins --testnet --baseline f.json --update C...   # (re)write a baseline file
npm run deploy:site                  # build + deploy the site to Vercel (needs `npx vercel login`)
npm run deploy:preview               # same build, Vercel preview URL only (production untouched)
```

## Layout

| Path | What |
|---|---|
| `packages/core` | Pinlock Scan: resolve, prove, keys, roles, pinplan, CLI |
| `contracts/pinlock` | the Pinlock library crate |
| `contracts/vault-demo` | demo vault using the library |
| `contracts/fixtures` | test contracts: upgradeable `dep` (oracle/source), immutable `relay`, SAC admin, manager |
| `apps/web` | static Next.js site (`NEXT_PUBLIC_SHOW_FINDINGS` controls the curated mainnet findings) |
| `.github/actions/pinlock-check` | Pinlock check: GitHub Action comparing a contract's pin plan with a committed baseline (example: `.github/workflows/pinlock-check.yml`, manual-only because its demo vault was changed on purpose; a real protocol runs it on a schedule against its own baseline) |
| `integrations/blend-v2` | Fork of Blend v2 at `0bf9b74d22`: SDK 30 bump + opt-in Pinlock oracle pin (`npm run test:blend`, not part of `verify`) |
| `proofs/testnet.json` | testnet transactions and live checks, re-checked by `verify:live` |
| `proofs/tx-archive.json` | each of those transactions' own result (status, error code, events), saved from RPC by `npm run archive:txs` |
| `research/` | mainnet research scripts and notes |
| `docs/INTEGRATE.md` | how a protocol adds Pinlock |
| `docs/CLAIMS.md` | every public claim and its evidence (`npm run verify:claims`) |
| `proofs/mainnet-pins.json` | combined counts from read-only mainnet pin plans (no protocol identities) |
| `ARCHITECTURE.md`, `PLAN.md` | design and plan |

## Security

Report vulnerabilities privately: see [SECURITY.md](SECURITY.md) for how, what is in scope (library, Scan, Action) and what to expect.

## License

Apache-2.0, for our own code. See [LICENSE](LICENSE). Copyright 2026 Aditi Gupta.

Pinlock's Apache-2.0 license covers our own code only. `integrations/blend-v2` stays under Blend's own terms: its `LICENSE` file says MIT, while its crate metadata says AGPL-3.0, so we treat the whole folder, including the Pinlock lines we added in it, as available under the stricter of those terms (AGPL-3.0). Both notices are kept unchanged and nothing is relicensed. See [integrations/README.md](integrations/README.md).
