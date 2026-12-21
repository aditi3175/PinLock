# DoraHacks submission: DRAFT (not published)

> Draft for Stellar Hacks: Full Orbit, due 2026-12-29 20:00 UTC. Placeholders: `[video]`, `[repo link]` (repo goes public after the old-commit purge), and the mainnet-findings paragraph, to be decided after the Dec 26 disclosure deadline. Re-read the numbers before submitting.

---

## Pinlock

**One line:** Your contract's behaviour changes when anything it depends on changes, even several levels deep. Pinlock makes it refuse until you review.

Pinlock Scan is the companion tool: it shows who can change a Stellar asset or contract, proven by simulation, and plans which dependencies to pin.

- Live site: https://pinlock-peach.vercel.app
- Repo: `[repo link]` (Apache-2.0)
- Demo video: `[video]`

## The problem

A Soroban protocol that calls another contract (an oracle, a token, a vault) gets whatever that contract's code does **today**. Contracts can upgrade in place, so the oracle a team reviewed in March may run different code in June, and the protocol's next deposit uses it without any review step.

It goes deeper than direct calls. If your vault calls an oracle B that can't be upgraded, and B reads its price from C, an upgrade of C changes your deposits while B's code hash stays the same.

For assets, the account a wallet shows as the issuer is often not what controls the asset. Every classic asset has a Stellar Asset Contract (SAC) whose admin can mint, freeze and claw back, and that admin can be a separate contract with its own roles and keys. Of the top 394 assets by stellar.expert rating on 2026-12-15, 152 had a deployed SAC, and for 14 of those the SAC admin was a contract, not the issuer.

## What we built

**1. Pinlock library** (Rust, Soroban SDK 30, `contracts/pinlock`)
- `pin(dep)` stores a dependency's live state: its Wasm hash (`Address::executable()`, which also resolves CAP-0085 shared-code fleets), or for an asset contract, its admin address **and** that admin's code: a SAC has no Wasm of its own to upgrade (it is built into the network), so a code-hash pin can't see the changes that matter for it.
- `require(dep)`, `require_all(deps)` and `require_pinned()` refuse in the same transaction as the call when a pinned dependency changed (`Error(Contract, #7007 CodeChanged)`, `#7008`, `#7009`). No funds move.
- Re-pins go through governance and a fixed delay set at init (at least one hour, enforced): proactive (`queue_repin` an announced hash, no downtime) or reactive (`queue_observed` after an unannounced upgrade). Unpin is immediate and safe, but re-trusting needs the full delay, so unpin-then-pin can't skip the notice period. A dependency the protocol no longer calls is retired through the same delay (`queue_retire`, then `retire`), which frees its slot.
- Deep dependencies: pin the contracts your dependencies call too; `require_pinned` checks every pin (up to 16).
- Pin by name: `pin_named` pins a dependency to a Stellar Registry name and version; `repin_named` moves it to a newer published version, at once in a managed registry, otherwise through the delay.
- Warn mode, per dependency, to adopt it without risking a halt: a changed dependency lets the call through and emits a `PinlockMismatch` event. Switching to enforce is immediate; switching back to warn goes through the delay, so governance can't turn protection off instantly.
- Integration guide: `docs/INTEGRATE.md`.

**2. Pinlock Scan** (TypeScript, `packages/core`, CLI and site)
- **Who can do what:** follows an asset to its SAC, admin contract and roles, then simulates each sensitive call (mint, freeze, clawback, upgrade, set_admin, role grants) with recording auth. The simulation names exactly which addresses must sign; Scan then counts their on-chain keys from signers and thresholds. Nothing is signed or sent. Rows it can't prove are labelled "unproven", with no claim either way.
- **Pins for a contract:** follows contract addresses through instance storage (up to 4 levels) and prints a dependency tree with each pin marked direct or indirect, the exact value to expect, the contract's own stored pin and `check()` result when it uses Pinlock, and what pins can't see.
- Runs in the browser against public RPC: no backend, no API keys.
- **Pinlock check (GitHub Action):** `.github/actions/pinlock-check` runs the pin plan on a contract, compares it with a committed baseline JSON (dependency code hashes, SAC admin and its code, the contract addresses each contract in the tree stores, role holders Scan finds inside dependencies) and fails the job with a readable diff on any change. Read-only: no keys, no transactions. CLI equivalent: `npm run scan -- --pins --baseline <file> <C...>`.

**3. Real-protocol integration** (`integrations/blend-v2`)
- Fork of Blend v2 at `0bf9b74d22`: SDK bump (contract logic unchanged; tests and one test mock updated only for SDK API changes, +441/−396 lines; 481/481 pass) + Pinlock integration (+122 lines in the pool, +255 lines of new tests, no upstream line changed; the same 481 Blend tests pass unchanged, plus 5 new Pinlock tests). The pool's oracle can be pinned (opt-in, pool admin as governance). A changed oracle then refuses new risk (new borrows, collateral withdrawals by users with debt: `#7007`) until a delayed re-pin; health checks, liquidations and auctions are never halted (they emit `PinlockMismatch` and go on). Measured on the same borrow: +159k CPU instructions (+3.0%), one more ledger read, +111 stroops in the SDK's fee estimate; pool Wasm +29.7%. Blend does not use or endorse Pinlock; this fork is not deployed.
- Same contract code as Blend's v2.0.0 release, whose Wasm Blend's v2 and v2.1 mainnet deployments run: no contract or test file changed between tag `v2.0.0` and `0bf9b74d22`, and both deployments' Backstop, Pool Factory and the pool Wasm their factories deploy have the release Wasm's exact hashes (read-only check: `npm run blend:mainnet -- --check`; v2.1 differs on-chain only in its Backstop's BLND:USDC pool).
- License: Pinlock's Apache-2.0 license covers our own code only. `integrations/blend-v2` stays under Blend's own terms: its `LICENSE` file says MIT, while its crate metadata says AGPL-3.0, so we treat the whole folder, including the Pinlock lines we added in it, as available under the stricter of those terms (AGPL-3.0). Both notices are kept unchanged and nothing is relicensed.

**4. Testnet proof** (`proofs/testnet.json`, `/demo`)
- vault-demo pinned its token and oracle; the oracle was upgraded (rate 100 → 105); the next deposit was **refused on-chain** with `#7007` in its own failed transaction, and the user's balance didn't change. Withdraw still worked; after governance re-pinned and the delay passed, deposits resumed.
- Deep dependency: a second vault whose oracle **can't be upgraded**, reading from a source that **was** upgraded. `check(oracle)` passes; the pinned source refuses; the deposit failed on-chain with `#7007`.
- Warn mode: a third vault pinned its oracle in warn mode. After the oracle upgrade, a deposit **went through** and its own events held one `PinlockMismatch { oracle, v1 hash, v2 hash }`. `set_enforce` then took effect at once (the next deposit was refused on-chain with `#7007`), and after `queue_warn` deposits stayed refused through the delay.
- Pin by name: on our own instance of the unmodified Stellar Registry v0.9.0 contract (same code hash as the official root registry, `f9be3fac…`; we are its manager), a vault pinned its oracle by name and version. After the oracle was upgraded to the newly published version, a deposit was refused on-chain (`#7007`); `repin_named` was accepted at once and the next deposit went through with no delay. On the **official** testnet registry's `unverified` namespace (no manager), the same re-pin was queued instead: a deposit during the delay was refused on-chain with `#7010`, and an unpublished version is refused with `#7018` (re-proven by simulation).
- Pinlock check: on a fresh testnet vault, the example workflow [passed](https://github.com/aditi3175/PinLock/actions/runs/50664620130) against its baseline; we then upgraded the oracle and moved the asset's admin on-chain, and the same workflow [failed](https://github.com/aditi3175/PinLock/actions/runs/50664721308) listing both changes. On a second vault, whose oracle is a relay with a setter, the workflow [passed](https://github.com/aditi3175/PinLock/actions/runs/50853823590); one `set_source` transaction then re-pointed the relay to another source with no code change, and the workflow [failed](https://github.com/aditi3175/PinLock/actions/runs/50854075079) naming the re-point, while on-chain every pin still matched and a deposit was accepted at the new source's rate. (Run links open once the repo is public.)
- Two permanent vaults are left in their refusing state, so `npm run verify:live` re-proves the refusals by simulation at any time, after the RPC's ~7-day transaction window; the warn vault is re-proven the same way (deposit goes through with the event).

## 60-second judge path

1. **Home** (https://pinlock-peach.vercel.app): the Vault → Oracle → Source diagram and three proof cards.
2. **[/demo](https://pinlock-peach.vercel.app/demo/)**: the testnet timeline. The red card is a real failed transaction; follow the link to stellar.expert.
3. **[/pins](https://pinlock-peach.vercel.app/pins/)**: the deep-dependency vault's tree. The source is an indirect pin, its stored hash differs from the live one, and `check` refuses it.
4. **[/scan](https://pinlock-peach.vercel.app/scan/)**: enter any `CODE:ISSUER` and watch it scan mainnet live in your browser.
5. **Code:** `npm ci && npm run verify` (offline; the same checks run in GitHub Actions), then `npm run verify:live` to re-check the testnet proofs.

## How it maps to the judging criteria

| Criterion | Evidence |
|---|---|
| **Working product (30)** | Live site; on-chain refusals as real failed testnet transactions, re-provable at any time with `verify:live`; live mainnet scans in the browser; CI on every push. |
| **Innovation (25)** | Dependency pinning brought to Soroban: SAC admin pins (an asset contract has no Wasm of its own, so a hash pin alone can't see a change of admin), CAP-0085 fleets, governed delayed re-pins, and indirect dependencies. On the Scan side, powers are proven by recording-auth simulation, not inferred from function names. Prior art is stated: EVM `EXTCODEHASH` allowlists, and Stellar Registry (complementary, see below). |
| **Market fit (25)** | Any Soroban protocol calling contracts it doesn't control: vaults, lending pools, aggregators. On 3 major mainnet DeFi protocols, 80% of the pinnable dependencies are indirect, and the only upgradeable ones are indirect (see below). Wallets, curators and RWA treasuries need the asset trust model written down and checkable. tupui (The Aha Company, Stellar Registry) raised the deep-dependency case; it was built the next day. |
| **Code quality (20)** | Small library with a test per accept/refusal rule, the deep-dependency and retire cases, warn mode, pins by Registry name (tested against the live registry's exact Wasm), an event test, a cost test with asserted bounds, and a state-machine property test (random sequences of every governance operation, upgrades and time warps, checked against a model; 12,000 steps per run) (91 tests); vault-demo integration tests on real Wasm fixtures (25); typed TS with offline fixture tests (113); every public claim mapped to its evidence in `docs/CLAIMS.md` and checked by `npm run verify`; CI; Apache-2.0. |

## Checked against mainnet protocols

We ran Scan's pin plan (read-only) on 3 major Stellar DeFi protocols on mainnet on 2026-12-20, ledgers 66,097,481–66,097,528. Only the combined counts are given here; no protocols are named. The counts are in `proofs/mainnet-pins.json`, produced by `scripts/aggregate-pins.mjs` from the pin plans (`npm run scan -- --pins --json <contract>`). The contract ids are withheld.

- **At least 45 contracts** across the three dependency trees (one tree hit Scan's 32-contract limit, so this is a lower bound). 44 can be pinned: 18 Wasm contracts and 26 asset contracts (SACs).
- **35 of the 44 pins (80%) are indirect**: contracts the protocol reaches only through another contract. The trees go up to 4 levels deep.
- **The only 2 Wasm dependencies with an upgrade-style function are both indirect** (2 or more levels down). This is the case that pinning only direct dependencies misses. "Upgrade-style" is by function name; who can call it wasn't checked, and it may well be by design.
- **6 middle contracts have `set_*`/`update_*` functions** that may re-point them to a different contract without any code change. On-chain pins don't see that; the baseline check catches it off-chain when it runs.

## Cost

A whole testnet deposit checking 3 pins (asset contract, oracle, the oracle's source), including the token transfer and the oracle call, declared a 2,197,678 CPU-instruction limit (of 100M per transaction) and paid 0.0826 XLM in fees. The cap is 16 pins.

## Limits

- Key custody is invisible on chain: "1 on-chain key" says nothing about how a key is held, and may be by design. On-chain key counts don't show off-chain controls: how a key is held, internal approvals, monitoring and policies aren't visible on-chain.
- Pins protect **new calls** through your contract; they can't stop an asset admin freezing or clawing back funds a contract already holds.
- Roles stored inside admin contracts (minter, blocklister) and signer changes on admin accounts don't change code or the SAC admin. Pins can't see them. Scan shows them when you run it; re-run it to see changes (there is no continuous monitoring).
- Dependency discovery reads instance storage only: contracts passed as call arguments or computed at runtime are missed, and an address in storage may never be called. A middle contract with a setter can re-point without a code change: on-chain pins don't see it; the baseline check catches it off-chain, but only when it runs.
- Scan proves powers for the admin patterns it has adapters for; anything else is "unproven".
- Testnet only for the library. No mainnet deployment.

## Mainnet findings

`[Decide after the Dec 26 disclosure deadline: include or omit. If included, state only proven rows, each with its ledger, "1 on-chain key" and "may be by design" wording, and link the site's findings once NEXT_PUBLIC_SHOW_FINDINGS is on. Source: research/FINDINGS.md. Next to any issuer finding, add: "On-chain key counts don't show off-chain controls: how a key is held, internal approvals, monitoring and policies aren't visible on-chain." Next to any USDY finding, add: "Ondo notes that on-chain permissions don't capture its full set of security controls and authorization processes; see Ondo's Security Philosophy: <public link>." Don't say Ondo reviewed it unless Ondo agrees.]`

## Feedback from Stellar developers

> "The thing I am not sure we do right now is the check on deep dependencies. Like A -> B -> C -> D if D changes and you just call B which is immutable."
>
> tupui (The Aha Company, Stellar Registry), Stellar Developers Discord #developer-chat, 2026-12-19. Quoted with permission (given 2026-12-19, covering all the messages quoted here).

That message became the transitive-pins feature: Scan's dependency tree, `require_pinned`, and the second testnet vault. Earlier in the same conversation, tupui called Pinlock "a different approach than the Stellar Registry. Might be complementary to some extent." The log is in `research/FEEDBACK.md`.

**Stellar Registry and Pinlock:** Registry tells you what a contract is (name, version, source) and can resolve calls by name. Pinlock checks on every guarded call that a dependency's live code, or an asset's admin, still matches what your protocol reviewed, with a delayed path to accept a new version. They compose, and that is now built: `pin_named` pins a dependency to a published name and version (and pins the registry itself), and `repin_named` moves it to the next published version, at once in a managed registry when the live code is already that version, otherwise through the delay. The fast re-pin is proven on testnet against our own instance of the unmodified Stellar Registry v0.9.0 contract; on the official registry, the fast path applies to names its manager has approved. On the official testnet registry (its `unverified` namespace) we proved what applies there: pin by name, the re-pin waiting for the delay (a deposit refused on-chain with `#7010` meanwhile), and the refusal of an unpublished version (`#7018`). See `research/NOVELTY.md` section 6. Pinlock is not affiliated with or endorsed by the Stellar Registry project.

## Future work

- **Mainnet:** an audited release of the library, and an integration a live protocol actually deploys (the Blend fork above is a demonstration, not deployed).
- Scan adapters for more admin patterns, and a wallet-embeddable "who controls this asset" panel from the TS library.
