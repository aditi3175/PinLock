# DoraHacks submission: DRAFT (not published)

> Draft for Stellar Hacks: Full Orbit, due 2026-12-29 20:00 UTC. Placeholders: `[video]`, `[repo link]` (repo goes public after the old-commit purge), and the mainnet-findings paragraph, to be decided after the Dec 26 disclosure deadline. Re-read the numbers before submitting.

---

## Pinlock

**One line:** Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review.

Pinlock Scan is the companion tool: it shows who can change a Stellar asset or contract, proven by simulation, and plans which dependencies to pin.

- Live site: https://pinlock-peach.vercel.app
- Repo: `[repo link]` (Apache-2.0)
- Demo video: `[video]`

## 60-second judge path

1. **Home** (https://pinlock-peach.vercel.app): the Vault → Oracle → Source diagram and three proof cards.
2. **[/demo](https://pinlock-peach.vercel.app/demo/)**: the testnet timeline. The red card is a real failed transaction; follow the link to stellar.expert.
3. **[/pins](https://pinlock-peach.vercel.app/pins/)**: the deep-dependency vault's tree. The source is an indirect pin, its stored hash differs from the live one, and `check` refuses it.
4. **[/scan](https://pinlock-peach.vercel.app/scan/)**: enter any `CODE:ISSUER` and watch it scan mainnet live in your browser.
5. **Code:** `npm ci && npm run verify` (offline; the same checks run in GitHub Actions), then `npm run verify:live` to re-check the testnet proofs.

## The problem

A Soroban protocol that calls another contract (an oracle, a token, a vault) gets whatever that contract's code does **today**. Contracts can upgrade in place, so the oracle a team reviewed in March may run different code in June, and the next deposit uses it without any review step. It goes deeper: if your vault calls an immutable oracle B that reads from C, an upgrade of C changes your deposits while B's code hash stays the same.

For assets, the issuer a wallet shows is often not what controls the asset. A classic asset's Stellar Asset Contract (SAC) has an admin that can mint, freeze and claw back, and that admin can be a separate contract with its own roles and keys. Of the top 394 assets by stellar.expert rating on 2026-12-15, 152 had a deployed SAC, and for 14 of those the SAC admin was a contract, not the issuer.

## What we built

**1. Pinlock library** (Rust, Soroban SDK 30, `contracts/pinlock`)
- `pin(dep)` stores a dependency's live state: its Wasm hash (`Address::executable()`, which also resolves CAP-0085 shared-code fleets), or for an asset contract, its admin address **and** that admin's code. A SAC has no Wasm of its own (it is built into the network), so a code-hash pin can't see the changes that matter for it.
- `require(dep)`, `require_all(deps)` and `require_pinned()` refuse in the same transaction when a pinned dependency changed (`#7007 CodeChanged`, `#7008`, `#7009`). No funds move.
- Re-pins go through governance and a fixed delay (at least one hour, enforced): proactive (`queue_repin` an announced hash, no downtime) or reactive (`queue_observed`). Unpin-then-pin can't skip the delay; a dependency no longer called is retired through the same delay.
- Deep dependencies: pin the contracts your dependencies call too; `require_pinned` checks every pin (up to 16).
- Pin by Stellar Registry name and version (`pin_named`, `repin_named`), and warn mode per dependency (the call goes through and emits `PinlockMismatch`; switching back to warn takes the delay).
- Integration guide: `docs/INTEGRATE.md`.

**2. Pinlock Scan** (TypeScript, `packages/core`, CLI and site; no backend, no API keys)
- **Who can do what:** follows an asset to its SAC, admin contract and roles, then simulates each sensitive call with recording auth. The simulation names exactly who must sign; Scan counts their on-chain keys. It lists which functions it simulated and which it didn't. Rows it can't prove are "unproven", with no claim either way. Nothing is signed or sent.
- **Pins for a contract:** follows contract addresses through instance storage (up to 4 levels) and prints the dependency tree, each pin direct or indirect, with the value to expect and the contract's own stored pin and `check()` result.
- **Pinlock check (GitHub Action):** compares the pin plan with a committed baseline (code hashes, SAC admin and its code, the addresses each contract stores, role holders) and fails with a readable diff on any change. Read-only.

**3. Real-protocol integration** (`integrations/blend-v2`)
- Fork of Blend v2 at `0bf9b74d22`: SDK bump (contract logic unchanged; tests and one test mock updated only for SDK API changes, +441/−396 lines; 481/481 pass) + Pinlock integration (+127 lines in the pool, +334 lines of new tests, no upstream line changed; the same 481 Blend tests pass unchanged, plus 7 new Pinlock tests). A changed oracle refuses new risk (new borrows, collateral withdrawals by users with debt: `#7007`) until a delayed re-pin; health checks, liquidations and auctions are never halted (they emit `PinlockMismatch` and go on). The cost: until governance re-pins, liquidations run at the changed oracle's prices, so a bad oracle can still liquidate healthy positions; Pinlock here stops new borrowing against those prices, not liquidations. Same borrow: +3.0% CPU instructions, +111 stroops (SDK fee estimate); pool Wasm +29.7%. Blend does not use or endorse Pinlock; this fork is not deployed.
- The fork's base, `0bf9b74d22`, has the same contract code as Blend's v2.0.0 release, whose Wasm Blend's v2 and v2.1 mainnet deployments run (read-only check: `npm run blend:mainnet -- --check`).
- License: our Apache-2.0 covers our own code only. `integrations/blend-v2` stays under Blend's own terms (`LICENSE` says MIT, crate metadata says AGPL-3.0), so we treat the whole folder, including our Pinlock lines, as available under the stricter of those terms (AGPL-3.0). Nothing is relicensed.

**4. Testnet proof** (`proofs/testnet.json`, `/demo`)
- vault-demo pinned its token and oracle; the oracle was upgraded; the next deposit was **refused on-chain** with `#7007` in its own failed transaction. Withdraw still worked; after a delayed re-pin, deposits resumed.
- Deep dependency: a vault whose oracle **can't be upgraded** reads from a source that **was** upgraded. `check(oracle)` passes; the deposit failed on-chain with `#7007`.
- Warn mode, pin by Registry name (on our own unmodified Registry v0.9.0 instance and on the official testnet registry), and the Pinlock check Action (a [passing](https://github.com/aditi3175/PinLock/actions/runs/50664620130) and a [failing](https://github.com/aditi3175/PinLock/actions/runs/50664721308) run on real changes; a re-point by one `set_source` transaction [caught](https://github.com/aditi3175/PinLock/actions/runs/50854075079) while every on-chain pin still matched). Run links open once the repo is public.
- Each transaction's own result is archived in `proofs/tx-archive.json`, and two vaults stay in their refusing state, so `npm run verify:live` re-proves the refusals at any time.
- Cost: a whole testnet deposit checking 3 pins declared a 2,197,678 CPU-instruction limit (of 100M per transaction) and paid 0.0826 XLM in fees.

## Why this is new on Soroban

| | Evidence (`docs/CLAIMS.md`) |
|---|---|
| **Asset contracts have no Wasm to hash.** A Stellar Asset Contract is built into the network, so a code-hash pin (the EVM `EXTCODEHASH` approach) can't see its admin change. Pinlock pins the SAC's admin address and the admin's own code. | L3, L4 |
| **Deep dependencies fail closed.** If you pin C, a change of C is refused even though B's own check passes. | L6, T3 |
| **Who must sign is proven, not guessed.** Scan simulates each sensitive call with recording auth, so the network names who must sign; functions it didn't simulate are listed as not checked. | S1, S9 |
| **Each layer for what it can see.** On-chain pins refuse changed code in the same transaction; a CI baseline check catches storage re-points (a middle contract switching its child) when it runs, which pins can't see. | L30, T15, T16 |

Prior art: EVM contracts pin code with `EXTCODEHASH` allowlists. Monitoring services (e.g. OpenZeppelin Monitor / Defender, Forta) alert on upgrades and admin changes; Pinlock refuses on-chain, in the same transaction. Stellar Registry records what a contract is, by name and version, and Pinlock can pin by it. Explorers such as stellar.expert show a contract's code hash and admin, but nothing refuses a call when they change.

## Who it's for

- **Protocol teams: the library.** Pin what your contract calls and guard the calls that open risk. Example: the Blend v2 fork (`integrations/blend-v2`), where a changed oracle refuses new borrows but never halts liquidations. Guide: `docs/INTEGRATE.md`.
- **Curators and risk teams: Pinlock Scan and the pinlock-check Action.** No integration needed. Run Scan before listing an asset or protocol (who can change it, proven by simulation), and the Action against a committed baseline in a scheduled CI job, so a change fails a job instead of going unnoticed.

## How it maps to the judging criteria

| Criterion | Evidence |
|---|---|
| **Working product (30)** | Live site; on-chain refusals as real failed testnet transactions, re-provable with `verify:live`; live mainnet scans in the browser; CI on every push. |
| **Innovation (25)** | The four points in "Why this is new on Soroban" above, with prior art named (EVM `EXTCODEHASH`, monitoring services, Stellar Registry, explorers). |
| **Market fit (25)** | Any Soroban protocol calling contracts it doesn't control (vaults, lending pools, aggregators), plus curators and risk teams with no integration ("Who it's for" above). On 3 major mainnet DeFi protocols, 80% of the pinnable dependencies are indirect (below). tupui (The Aha Company, Stellar Registry) raised the deep-dependency case; it was built the next day. |
| **Code quality (20)** | Small library with a test per accept/refusal rule and a state-machine property test (random sequences of every governance operation, code upgrades, SAC admin changes and time warps, checked against a model; 24,000 steps per run) (91 tests); vault-demo integration tests on real Wasm (25); typed TS with offline fixture tests (114); every public claim points to its evidence in `docs/CLAIMS.md`, checked by `npm run verify`; CI; Apache-2.0. |

## Checked against mainnet protocols

Scan's pin plan (read-only) on 3 major Stellar DeFi protocols, 2026-12-20, ledgers 66,097,481–66,097,528. Combined counts only; the protocols aren't named and the contract ids are withheld (`proofs/mainnet-pins.json`, from `scripts/aggregate-pins.mjs`).

- **At least 45 contracts** across the three trees (one hit Scan's 32-contract limit). 44 can be pinned: 18 Wasm, 26 SACs.
- **35 of the 44 pins (80%) are indirect**, up to 4 levels deep. **The only 2 Wasm dependencies with an upgrade-style function are both indirect**: the case pinning only direct dependencies misses ("upgrade-style" is by function name; it may well be by design).
- **6 middle contracts have `set_*`/`update_*` functions** that may re-point them without a code change. On-chain pins don't see that; the baseline check catches it when it runs.

## Limits

- "1 on-chain key" says nothing about how a key is held, and may be by design. On-chain key counts don't show off-chain controls: how a key is held, internal approvals, monitoring and policies aren't visible on-chain.
- Pins protect **new calls** through your contract; they can't stop a freeze or clawback of funds a contract already holds.
- Roles inside admin contracts and signer changes on admin accounts don't change code or the SAC admin; pins can't see them. Scan shows them when you run it (no continuous monitoring).
- Discovery reads instance storage only; a setter re-point is caught off-chain by the baseline check, only when it runs.
- Pinlock doesn't cover the integrating contract's own upgrades: put them behind a timelock at least as long as the delay.
- Testnet only for the library. No mainnet deployment.

## Mainnet findings

Issuers were contacted before publishing; one replied with context that we include.

`[Decide after the Dec 26 disclosure deadline: include or omit. If included, state only proven rows, each with its ledger, "1 on-chain key" and "may be by design" wording, and link the site's findings once NEXT_PUBLIC_SHOW_FINDINGS is on. Source: research/FINDINGS.md. Next to any issuer finding, add: "On-chain key counts don't show off-chain controls: how a key is held, internal approvals, monitoring and policies aren't visible on-chain." Next to any USDY finding, add: "Ondo notes that on-chain permissions don't capture its full set of security controls and authorization processes; see Ondo's Security Philosophy: <public link>." Don't say Ondo reviewed it unless Ondo agrees.]`

## Feedback from Stellar developers

> "The thing I am not sure we do right now is the check on deep dependencies. Like A -> B -> C -> D if D changes and you just call B which is immutable."
>
> tupui (The Aha Company, Stellar Registry), Stellar Developers Discord #developer-chat, 2026-12-19. Quoted with permission (given 2026-12-19, covering all the messages quoted here).

That message became the transitive-pins feature. Earlier in the same conversation, tupui called Pinlock "a different approach than the Stellar Registry. Might be complementary to some extent." Log: `research/FEEDBACK.md`.

**Stellar Registry and Pinlock:** Registry tells you what a contract is (name, version, source). Pinlock checks on every guarded call that a dependency's live code, or an asset's admin, still matches what your protocol reviewed, with a delayed path to accept a new version. They compose: `pin_named` pins a published name and version, and `repin_named` moves to the next one (at once in a managed registry when the live code is already that version, otherwise through the delay). Proven on testnet (above); details in `research/NOVELTY.md` section 6. Pinlock is not affiliated with or endorsed by the Stellar Registry project.

## Future work

- **Mainnet:** an audited release of the library, and an integration a live protocol actually deploys (the Blend fork above is a demonstration, not deployed).
- Scan adapters for more admin patterns, and a wallet-embeddable "who controls this asset" panel from the TS library.
