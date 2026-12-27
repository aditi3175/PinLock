# DoraHacks submission: DRAFT (not published)

> Draft for Stellar Hacks: Full Orbit, due 2026-12-29 20:00 UTC. Re-read the numbers before submitting.

---

## Pinlock

**One line:** Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review.

Pinlock Scan is the companion tool: it shows who can change a Stellar asset or contract, proven by simulation, and plans which dependencies to pin.

- Live site: https://pinlock-peach.vercel.app
- Repo: https://github.com/aditi3175/PinLock (Apache-2.0)
- Demo video: https://www.youtube.com/watch?v=xeygyQBowyY

## 60-second judge path

1. **[Home](https://pinlock-peach.vercel.app)**: the hero; **What Pinlock adds** (pins, a notice period, a same-transaction check, exits never blocked); the evidence cards (deep-vault refusal, Blend fork); **Three calls**, the integration in code.
2. **[/demo](https://pinlock-peach.vercel.app/demo/)**: the testnet replay, step by step. The red step is a real failed transaction: [stellar.expert](https://stellar.expert/explorer/testnet/tx/160a247de112b18c6c1aab99ecf50b4c7f2dfdc568c51e105c14f5a54b96d284) or [Horizon](https://horizon-testnet.stellar.org/transactions/160a247de112b18c6c1aab99ecf50b4c7f2dfdc568c51e105c14f5a54b96d284).
3. **[/scan](https://pinlock-peach.vercel.app/scan/)**: press **Try: USDY**, or enter any `CODE:ISSUER`; it scans mainnet live in your browser.
4. **[/proof](https://pinlock-peach.vercel.app/proof/)**: every claim, with its evidence.
5. **Code:** `npm ci && npm run verify` (offline; the same checks run in GitHub Actions), then `npm run verify:live` to re-check the testnet proofs.

## The problem

A Soroban protocol calling another contract (an oracle, a token, a vault) gets whatever that contract's code does **today**. Contracts upgrade in place: the oracle reviewed in March may run different code in June, and the next deposit uses it unreviewed. It goes deeper: if your vault calls an immutable oracle B that reads from C, upgrading C changes your deposits while B's code hash stays the same.

For assets, the issuer a wallet shows often isn't what controls the asset: a classic asset's Stellar Asset Contract (SAC) has an admin that can mint, freeze and claw back, and it can be a separate contract with its own roles and keys. Of the top 394 assets by stellar.expert rating on 2026-12-15, 152 had a deployed SAC, and for 14 of those the SAC admin was a contract, not the issuer.

## What we built

**1. Pinlock library** (Rust, Soroban SDK 30, `contracts/pinlock`)
- `pin(dep)` stores a dependency's live state: its Wasm hash (`Address::executable()`, which also resolves CAP-0085 shared-code fleets), or for an asset contract (a SAC has no Wasm of its own), its admin address **and** that admin's code.
- `require(dep)`, `require_all(deps)` and `require_pinned()` refuse in the same transaction when a pinned dependency changed (`#7007 CodeChanged`, `#7008`, `#7009`). No funds move.
- Re-pins need governance and a delay (at least one hour, enforced): proactive (`queue_repin` an announced hash, no downtime) or reactive (`queue_observed`). Unpin-then-pin can't skip it; retiring a dependency takes the same delay.
- Deep dependencies: pin the contracts your dependencies call too; `require_pinned` checks every pin (up to 16).
- Pin by Stellar Registry name and version (`pin_named`, `repin_named`), and warn mode per dependency (the call goes through and emits `PinlockMismatch`; switching back to warn takes the delay).

**2. Pinlock Scan** (TypeScript, `packages/core`, CLI and site; no backend, no API keys)
- **Who can do what:** follows an asset to its SAC, admin contract and roles, then simulates each sensitive call with recording auth, which names who must sign; Scan counts their on-chain keys and lists functions simulated and not. Rows it can't prove are "unproven". Nothing is signed or sent.
- **Pins for a contract:** follows addresses through instance storage (up to 4 levels) into a dependency tree: each pin direct or indirect, its expected value, the stored pin and `check()` result.
- **Pinlock check (GitHub Action, read-only):** compares the pin plan with a committed baseline (code hashes, SAC admin and its code, stored addresses, role holders) and fails with a readable diff on any change.

**3. Real-protocol integration** (`integrations/blend-v2`)
- Fork of Blend v2 at `0bf9b74d22`: an SDK bump (contract logic unchanged; only tests and one test mock changed, for SDK API changes: +441/−396 lines; 481/481 pass), then Pinlock (+127 lines in the pool, +334 lines of new tests, no upstream line changed; the same 481 Blend tests pass unchanged, plus 7 new Pinlock tests). A changed oracle refuses new risk (new borrows, collateral withdrawals by users with debt: `#7007`) until a delayed re-pin; health checks, liquidations and auctions are never halted (they emit `PinlockMismatch` and go on). The cost: until governance re-pins, liquidations run at the changed oracle's prices, so a bad oracle can still liquidate healthy positions; Pinlock here stops new borrowing against those prices, not liquidations. Same borrow: +3.0% CPU instructions, +111 stroops (SDK fee estimate); pool Wasm +29.7%. Blend does not use or endorse Pinlock; this fork is not deployed.
- `0bf9b74d22` has the same contract code as Blend's v2.0.0 release, whose Wasm Blend's v2 and v2.1 mainnet deployments run (read-only check: `npm run blend:mainnet -- --check`).
- License: our Apache-2.0 covers our own code only. `integrations/blend-v2` stays under Blend's terms (`LICENSE` says MIT, crate metadata AGPL-3.0); we treat the whole folder, our lines included, as available under the stricter of those terms (AGPL-3.0). Nothing is relicensed.

**4. Testnet proof** (`proofs/testnet.json`, `/demo`)
- vault-demo pinned its token and oracle; after the oracle upgrade, the next deposit was **refused on-chain** with `#7007` in its own failed transaction. Withdraw still worked; after a delayed re-pin, deposits resumed.
- Deep dependency: a vault's oracle **can't be upgraded**, but its source **was**. `check(oracle)` passes; the deposit failed on-chain with `#7007`.
- Warn mode, pin by Registry name (on our own unmodified Registry v0.9.0 instance and on the official testnet registry), and the Pinlock check Action (a [passing](https://github.com/aditi3175/PinLock/actions/runs/50664620130) and a [failing](https://github.com/aditi3175/PinLock/actions/runs/51961516501) run on real changes; a re-point by one `set_source` transaction [caught](https://github.com/aditi3175/PinLock/actions/runs/51961521600) while every on-chain pin still matched). Run links open once the repo is public.
- Each transaction's result is archived (`proofs/tx-archive.json`); two vaults stay refusing, so `npm run verify:live` re-proves the refusals any time.
- Cost: a whole testnet deposit checking 3 pins declared a 2,197,678 CPU-instruction limit (of 100M per transaction) and paid 0.0826 XLM in fees.

## Why this is new on Soroban

| | Evidence (`docs/CLAIMS.md`) |
|---|---|
| **Asset contracts have no Wasm to hash**, so a code-hash pin (the EVM `EXTCODEHASH` approach) can't see a SAC's admin change. Pinlock pins the admin address and the admin's code. | L3, L4 |
| **Deep dependencies fail closed**: pin C, and a change of C is refused though B's own check passes. | L6, T3 |
| **Who must sign is proven, not guessed**: recording-auth simulation names the signers; functions not simulated are listed as not checked. | S1, S9 |
| **Each layer for what it can see.** Pins refuse changed code in the same transaction; the CI baseline check catches storage re-points (a middle contract switching its child) when it runs. | L30, T15, T16 |

Prior art: EVM contracts pin code with `EXTCODEHASH` allowlists. Monitoring services (OpenZeppelin Monitor / Defender, Forta) alert on upgrades and admin changes; Pinlock refuses on-chain, in the same transaction. Explorers show a contract's code hash and admin; none refuses a call when they change.

## Who it's for

- **Protocol teams: the library.** Pin what you call, guard the calls that open risk (see the Blend fork). Guide: `docs/INTEGRATE.md`.
- **Curators and risk teams: Pinlock Scan and the pinlock-check Action.** No integration: Scan before listing an asset or protocol; the Action against a committed baseline in scheduled CI, so a change fails a job instead of going unnoticed.

## How it maps to the judging criteria

| Criterion | Evidence |
|---|---|
| **Working product (30)** | Live site; refusals as real failed testnet transactions, re-provable with `verify:live`; live mainnet scans in-browser; CI on every push. |
| **Innovation (25)** | "Why this is new on Soroban", with prior art. |
| **Market fit (25)** | Any Soroban protocol calling contracts it doesn't control (vaults, lending pools, aggregators), plus curators and risk teams. On 3 major mainnet DeFi protocols, 80% of pinnable dependencies are indirect (below). |
| **Code quality (20)** | Library: a test per accept/refusal rule plus a state-machine property test against a model (all governance operations, upgrades, SAC admin changes, time warps; 24,000 steps per run), 91 tests; vault-demo on real Wasm, 25; typed TS with offline fixtures, 114; every public claim tied to evidence in `docs/CLAIMS.md`, checked in CI. |

## Checked against mainnet protocols

Scan's read-only pin plan on 3 major Stellar DeFi protocols, 2026-12-20, ledgers 66,097,481–66,097,528. Combined counts only, protocols and contract ids withheld (`proofs/mainnet-pins.json`, from `scripts/aggregate-pins.mjs`).

- **At least 45 contracts** across the three trees (one hit Scan's 32-contract limit). 44 can be pinned: 18 Wasm, 26 SACs.
- **35 of the 44 pins (80%) are indirect**, up to 4 levels deep. **The only 2 Wasm dependencies with an upgrade-style function are both indirect**, which pinning only direct dependencies misses ("upgrade-style" is by function name; may be by design).
- **6 middle contracts have `set_*`/`update_*` functions** that may re-point them without a code change: invisible to pins, caught by the baseline check when it runs.

## Limits

- "1 on-chain key" may be by design: how a key is held, internal approvals, monitoring and policies aren't visible on-chain.
- Pins protect **new calls**, not funds a contract already holds (freeze, clawback).
- Role and signer changes inside admin contracts and accounts change neither code nor the SAC admin, so pins can't see them; Scan shows them when run (no continuous monitoring).
- Discovery reads instance storage only; a setter re-point is caught by the baseline check only when it runs.
- Pinlock doesn't cover your own contract's upgrades: put them behind a timelock at least as long as the delay.
- The library is testnet only; no mainnet deployment.

## Mainnet findings

Published finding: USDY, shown on Pinlock Scan (/scan/?q=USDY) and backed by claim M8, with Ondo's public Security Philosophy linked for issuer context. Other issuers are not named; per-issuer proofs stay private until each issuer agrees to be named.

Of the other issuers' contracts we simulated in detail, 2 have a role where a single on-chain key can move funds or approve an upgrade (issuers not named; off-chain controls aren't visible on-chain).

## Feedback from Stellar developers

> "The thing I am not sure we do right now is the check on deep dependencies. Like A -> B -> C -> D if D changes and you just call B which is immutable."
>
> tupui (The Aha Company, Stellar Registry), Stellar Developers Discord #developer-chat, 2026-12-19. Quoted with permission (given 2026-12-19, covering all messages quoted here).

That message became the transitive-pins feature, built the next day. Earlier, tupui called Pinlock "a different approach than the Stellar Registry. Might be complementary to some extent." Log: `research/FEEDBACK.md`.

**Stellar Registry and Pinlock:** Registry says what a contract is (name, version, source); Pinlock checks on each guarded call that a dependency's live code, or an asset's admin, still matches what you reviewed. They compose: `pin_named` pins a published name and version, and `repin_named` moves to the next one (at once in a managed registry when the live code is already that version, otherwise through the delay). Proven on testnet; details: `research/NOVELTY.md` section 6. Pinlock isn't affiliated with or endorsed by the Stellar Registry project.

## Future work

- **Mainnet:** an audited release, and an integration a live protocol deploys (the Blend fork is a demonstration, not deployed).
- Scan adapters for more admin patterns; a wallet-embeddable "who controls this asset" panel.
