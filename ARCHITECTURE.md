# Pinlock: architecture

Status (2026-12-21, as of commit `9347892`): built, tested and proven on testnet. Features are frozen from 2026-12-25; after that only fixes and docs. Deadline 2026-12-29 20:00 UTC.

Every number here is in [docs/CLAIMS.md](docs/CLAIMS.md) with its evidence; `npm run verify` checks it.

## One line

Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review.

It has two parts:
- **The Pinlock library** (on-chain, crate `pinlock`): lets a Soroban contract refuse, in the same transaction, to call a dependency whose code or admin has changed since it was reviewed.
- **Pinlock Scan** (companion tool, off-chain): who can change a Stellar asset or contract, and how many keys that takes.

Pinlock Scan finds the risk. The library enforces the pins. Pinlock Scan also covers what the library can't see.

## Evidence this design rests on

| Claim | Where it was checked | CLAIMS |
|---|---|---|
| A contract can read another contract's current Wasm hash (`Address::executable()`) | testnet, `spikes/executable/RESULTS.md` part 1; library tests | L1, L27 |
| CAP-0085 fleet re-points show up as a new resolved hash | same, part 1; `r7_fleet_repoint_refused` | L5, L27 |
| SACs report only `StellarAsset`; a SAC has no Wasm of its own | same, part 1; `pin_sac_stores_admin_and_admin_exec` | L4, L27 |
| A contract can read a SAC's admin (`admin()`) and that admin's hash in the same tx | same, part 2 | L3, L27 |
| Pinning the admin address is needed, not just the hash (B ran the same code as A) | same, part 2; `r8_sac_admin_handed_to_contract_with_same_code_refused` | L3, L27 |
| Role changes inside an admin contract change neither address nor hash | follows from part 2, plus mainnet reads of admin storage (`research/`) | S7 |
| Mainnet scan results for named issuers are held until disclosure with each issuer is complete | `research/FINDINGS.md` | – |
| Mainnet permission findings: USDY (owner: 1 on-chain key), shown with Ondo's context note | `research/FINDINGS.md` | M8 |

About the last row: on-chain key counts don't show off-chain controls: how a key is held, internal approvals, monitoring and policies aren't visible on-chain. "1 on-chain key" may be by design.

## Components

```
                         mainnet / testnet RPC
                                  │
        ┌─────────────────────────┴──────────────────────────┐
        │                                                    │
 Pinlock Scan (TypeScript, off-chain)            Pinlock (Rust, on-chain)
 ────────────────────────────────────            ─────────────────────────────────
 packages/core                                   contracts/pinlock   library crate, embedded
   resolve   asset → SAC → admin → roles           pin / check / re-pin / retire
   prove     simulate (recording auth):            enforce or warn per pin
             which addresses must sign               (PinlockMismatch event)
   keys      signer weights / thresholds           require_pinned: every pin,
             → "N on-chain keys"                     incl. deep (indirect) ones
   roles     powers in role storage                pin_named / repin_named:
             (no pin can see them)                   Stellar Registry name+version
   pinplan   pins to set, direct + indirect      contracts/vault-demo   example integrator
             (dependency tree, up to 4 levels)   contracts/fixtures     dep, relay, sacadmin,
   baseline  diff against a committed plan                              manager, Registry v0.9.0
   cli.ts    npm run scan                        integrations/blend-v2  fork of Blend v2 at
 apps/web    static Next.js site, read-only                             0bf9b74d22: oracle pinned
                                                                        (opt-in, not deployed)
 .github/actions/pinlock-check
   GitHub Action: fail with a diff when a contract's
   pin plan moved from its committed baseline
```

### Pinlock Scan (off-chain)

Input: an asset code:issuer, a SAC address, or any contract address.

1. **resolve**: SAC address from the asset. SAC `Admin` from instance storage. If the admin is a contract: read its Wasm, list its functions from the spec, and find role holders with generic adapters (instance storage keys, zero-argument getters returning an address, and AccessControl-style `get_role_member`). Recurse once into contract role holders.
2. **prove**: for each power (upgrade, mint, clawback, freeze/blocklist, set_admin, role grant), build the call and simulate it in recording-auth mode. The addresses that must sign come from the simulation, not from guessing. A failed simulation is reported as "unproven", never as safe.
3. **keys**: for each signing address that is an account, read its signers and thresholds from its ledger entry (RPC). "1 on-chain key" means one signature reaches the account's medium threshold; it says nothing about custody.
4. **roles**: flag powers that live in role storage, such as minter, blocklister, pauser, operator. These change without any code or admin change, so **library pins can't see them**. Pinlock Scan says so on every such row.
5. **pinplan**: for a contract the user integrates, output the Pinlock pins to set: `Code(hash)` for Wasm dependencies and `Sac(admin, admin_exec)` for SAC tokens. It follows contract addresses through instance storage up to 4 levels and marks each pin direct or indirect, plus the role rows that Pinlock won't cover.
6. **baseline**: `--baseline f.json` compares a pin plan with a committed one and exits 1 with a diff (code, SAC admin, role holders, dependencies appearing or disappearing, and re-points: a change in the contract addresses any contract in the tree stores). The `pinlock-check` GitHub Action runs this; the example workflow is manual-only.

Output: JSON (the source of truth), rendered by the CLI and the site. Every row carries the ledger it was read at. Recorded fixtures let the tests recompute it offline.

Tone: "1 on-chain key", "may be by design", "unproven" when a simulation can't prove it.

### Pinlock (on-chain)

A `no_std` Rust library crate. A protocol embeds it, keeps Pinlock's state in its own storage, and calls `pinlock::require(&env, &dep)` before calling a dependency.

**Pin state** (per dependency address):

| Dependency kind (from `executable()`) | Pinned value |
|---|---|
| Wasm contract (incl. CAP-0085 fleet member) | `Code(wasm_hash)` |
| Stellar Asset Contract | `Sac(admin_address, admin_executable)` |
| Account / missing | refused at pin time (`NotAContract` 7006 / `Missing` 7005) |

**Rules**, in the order `check` applies them (tests named `r1_…` to `r9_…`; CLAIMS L29):

| # | Situation | Result |
|---|---|---|
| R1 | Pinlock not initialised | `NotInitialized` |
| R2 | dependency never pinned, or unpinned / retired with no matching re-pin | `NotPinned` |
| R3 | dependency (or its SAC admin) no longer resolves | `Missing` |
| R4 | observed == pinned | **accept** |
| R5 | observed == queued next pin, delay passed | **accept**, promote next → current, emit event |
| R6 | observed == queued next pin, delay not passed | `RepinPending` |
| R7 | Wasm hash differs | `CodeChanged` |
| R8 | SAC admin address differs | `AdminChanged` |
| R9 | SAC admin address same, admin code differs | `AdminCodeChanged` |

**Governance** (one `Address` set at init: a multisig account, DAO contract or timelock, whatever the protocol already uses). All of these call `governance.require_auth()`:

- `pin(dep)`: first pin, reads the live state. Immediate only if `dep` has **never** been pinned, because nothing was trusted before. Returns `AlreadyPinned` if a pin is active, and `PreviouslyPinned` if `dep` was unpinned.
- `queue_repin(dep, expected)`: schedules `expected` to become acceptable at `now + delay`. This is the **proactive path**: the dependency team announces the new hash, governance queues it, and if the delay has passed by the time the upgrade lands, the protocol never stops.
- `queue_observed(dep)`: same, but uses the state observed right now. This is the **reactive path** after an unannounced upgrade: calls stay refused until the delay passes.
- `cancel_repin(dep)`
- `unpin(dep)`: stops trusting `dep`. Calls then refuse with `NotPinned`, so this is safe to do immediately. It leaves a permanent `Unpinned { at }` marker and drops any queued re-pin. Trusting `dep` again requires `queue_repin` plus the full delay, so `unpin` + `pin` can't be used to skip the delay.
- `queue_retire(dep)` → after the delay, `retire(dep)`: for a dependency the protocol no longer calls (for example after migrating to a new oracle). Retiring removes `dep` from the pinned set, which frees its slot, so `require_pinned` stops checking it. `dep` is checked as before until `retire` runs. It leaves a permanent `Retired { at }` marker: `pin` stays refused (`PreviouslyPinned`), and re-trusting needs `queue_repin` (which puts it back in the set, refused) plus the full delay. `cancel_retire(dep)` drops a queued retire. A dependency has one queued change at a time: queueing a re-pin replaces a queued retire, and vice versa. Errors: `RetirePending` (7014) before the delay, `NoRetireQueued` (7015).

**Deep dependencies (A → B → C).** If the protocol calls B and B calls C, an upgrade of C changes what the call does while B's code hash stays the same. Pin C as well (Pinlock Scan's pin plan lists it as an *indirect* pin) and guard with:

- `require_pinned()`: checks **every** pinned dependency, in pin order, and refuses with the first failure's code. Refuses with `NotPinned` when nothing is pinned yet (fail closed).
- `require_all(deps)`: checks an explicit list.
- `pinned()`: the pinned set. Unpinned dependencies **stay in the list**: an unpin means "refuse", not "stop checking". Otherwise governance could unpin C instantly and let it change with no delay. Only a delayed `retire` removes a dependency.
- At most `MAX_PINS = 16` dependencies in the set (`TooManyPins`, 7013); unpinned ones count until retired.

**Cost.**
- Native test, `check_pinned` alone, host work only (no guest Wasm): about 141k CPU instructions for 1 pin, 392k for 4, 1.59M for 16.
- Testnet, a whole `deposit` with 3 pins (token SAC, oracle, the oracle's source), including the token transfer and the oracle call: tx `d25e0113eaa968dff8e95d1d1d2d10cc9fead7d2acf284eff2e6e73f78220efd`, 2026-12-20.
  - CPU instruction limit the signed tx declared (set by simulation): 2,197,678, out of a 100M per-transaction limit.
  - Fee charged on-chain (Horizon `fee_charged`): 825,710 stroops (0.0826 XLM); simulation's minimum resource fee was 952,652 stroops.
  - RPC doesn't report the instructions actually used, so the declared limit is the figure given here.
- Blend v2 fork, the same borrow before and after pinning the oracle: +158,932 CPU instructions (+3.0%), one more ledger read, +111 stroops (SDK fee estimate); pool Wasm 50,624 → 65,644 bytes (+29.7%).
- 16 pins look affordable on that evidence, so the cap stays at 16. The cap bounds worst-case cost; it isn't a hard host limit.
- Per check: one `executable()` lookup, plus one `admin()` call for SAC pins.

`delay` is set once at init (seconds, ledger timestamp) and must be at least `MIN_DELAY` = 3,600 s (one hour); a shorter one is refused with `DelayTooShort` (7016), so a contract can't be deployed with a notice period nobody could react to. It can't be changed afterwards. That's deliberate, so that governance can't shorten its own notice period.

**Why a delay at all:** without one, a compromised governance key could re-pin to malicious code instantly, and the pin would add nothing. The delay gives users time to see a queued re-pin and leave.

**Pin by name** (Stellar Registry): `pin_named(dep, registry, wasm_name, version)` pins `registry.fetch_hash(wasm_name, Some(version))` (refusing `NotThatVersion` 7017 if `dep` isn't running it, `NotPublished` 7018 if it isn't published) and pins the registry contract too. `repin_named(dep, new_version)` promotes at once only if `registry.manager()` is set, the registry still matches its pin and `dep`'s live code is the new version's hash; otherwise it queues that hash like `queue_repin`. `NotNamed` 7019 for a dependency not pinned by name. The check on every guarded call is unchanged: no registry call on the hot path. Fixture and cited Registry behaviour: `contracts/fixtures/wasm/REGISTRY.md`.

**Warn mode** (per pin): `Enforce` (default) refuses a mismatch (R6–R9); `Warn` lets the call through and emits `PinlockMismatch { dep, expected, observed }`. `pin_warn(dep)` (never-pinned only) and `set_enforce(dep)` are immediate; `queue_warn(dep)` stores `EnforceUntil(now + delay)`, so turning protection off can't skip the delay. `unpin`/`retire` reset to `Enforce`. R2, R3 (missing / not a contract) and R5 (promotion) are unchanged in warn mode.

**Errors**: 7001–7019, listed in `docs/INTEGRATE.md` section 7.

**Events** (first topic is the snake-case name, e.g. `pinlock_pinned`; second is `dep`): `PinlockPinned`, `PinlockNamedPinned`, `PinlockRepinQueued`, `PinlockRepinNamed`, `PinlockRepinPromoted`, `PinlockRepinCancelled`, `PinlockUnpinned`, `PinlockRetireQueued`, `PinlockRetireCancelled`, `PinlockRetired`, `PinlockWarnQueued`, `PinlockModeSet`, `PinlockMismatch`.

**What Pinlock does not do (stated in README and pitch):**
- It protects calls made **through** the integrating contract. It doesn't stop an upgraded token or admin from freezing or clawing back funds already sitting in the pool, because that needs no call from the pool.
- It doesn't see role changes stored inside an admin contract (new minter, new blocklister). Pinlock Scan covers those, off-chain.
- It doesn't see signer changes on an admin **account** (`exec = Account`). Pinlock Scan covers those too.
- **Integrator caveat:** the protocol's own upgrade path, and any admin function that changes which dependency addresses it calls, needs a delay at least as long as the Pinlock delay. Otherwise governance could skip Pinlock by upgrading the protocol, or by pointing it at a fresh, never-pinned address that `pin` accepts immediately.

### Real-protocol integration (`integrations/blend-v2`)

A fork of Blend v2 at `0bf9b74d22`. The fork's base, `0bf9b74d22`, has the same contract code as Blend's v2.0.0 release, whose Wasm Blend's v2 and v2.1 mainnet deployments run; the fork itself adds the SDK bump and the Pinlock lines. Two separately reported steps: the SDK 30 bump (contract logic unchanged; 481/481 tests pass) and the Pinlock integration (+127 lines in the pool, +334 lines of new tests, no upstream line changed; the same 481 Blend tests pass unchanged, plus 7 new Pinlock tests). A pool that opts in pins its oracle; a changed oracle refuses new risk (new borrows, collateral withdrawals with debt: `#7007`) until a delayed re-pin, and never halts health checks, liquidations or auctions (they emit `PinlockMismatch` and go on). Not deployed; Blend does not use or endorse Pinlock. Details and license: `integrations/README.md`.

## Repo layout

```
StellarFullOrbit/
├─ README.md   ARCHITECTURE.md   PLAN.md   SECURITY.md   LICENSE
├─ Cargo.toml                     workspace (pinlock, vault-demo, fixtures)
├─ contracts/
│  ├─ pinlock/                    the library + tests
│  ├─ vault-demo/                 example integrator + tests
│  └─ fixtures/                   test-only contracts, no auth on purpose
│     ├─ dep/  relay/  setrelay/  sacadmin/  manager/
│     └─ wasm/                    built fixtures + Registry v0.9.0 (REGISTRY.md)
├─ packages/core/                 Pinlock Scan (resolve, prove, keys, roles, pinplan, baseline, CLI)
├─ apps/web/                      the static site
├─ integrations/
│  ├─ README.md                   what was changed, numbers, license
│  └─ blend-v2/                   the Blend v2 fork (own toolchain; not in verify or CI)
├─ docs/                          CLAIMS.md (claims ledger), INTEGRATE.md, SUBMISSION.md
├─ proofs/                        testnet.json, mainnet-pins.json, blend-v2-*.json
├─ .github/
│  ├─ workflows/                  verify.yml (CI), pinlock-check.yml (manual example)
│  ├─ actions/pinlock-check/      the GitHub Action
│  └─ pinlock/                    committed pin-plan baselines
├─ scripts/                       verify-claims, verify-live, testnet deploys, extend-ttl,
│                                 test-blend, blend-mainnet, deploy-site
├─ research/                      mainnet research scripts and notes
└─ spikes/executable/             the two design spikes (frozen)
```

## Checks

`npm run verify` (offline; CI runs the same on every push and pull request):
1. `npm run test:contracts`: `cargo test -p pinlock -p vault-demo`. Every rule R1–R9, the governance paths, warn mode, pin by name, deep dependencies and cost.
2. `npm run typecheck`: TypeScript check of Pinlock Scan (`packages/core`).
3. `npm run test:scan`: Pinlock Scan tests on recorded RPC fixtures (offline, deterministic).
4. `npm run verify:claims`: every row of `docs/CLAIMS.md` has its evidence (tests exist with the stated counts, proof values match, files contain the quoted text, line counts recompute). `-- --live` also fetches each cited URL.

Separate, because they need the network or their own toolchain:
- `npm run verify:live`: re-checks every recorded testnet transaction (RPC, Horizon after RPC's ~7-day window) and re-simulates the permanent vaults' refusals now. Signs nothing.
- `npm run test:blend -- --docker`: the Blend fork's full test suite (Rust 1.91, stellar-cli 30, about 25 minutes); writes `proofs/blend-v2-tests.json`.
- `npm run blend:mainnet -- --check`: read-only check that both Blend mainnet deployments run the v2.0.0 release Wasm and that no contract or test file changed between that tag and the commit we forked.

## Testnet entry lifetimes

Everything the permanent demos read lives in TTL'd ledger entries. `npm run extend:ttl` (`scripts/extend-ttl.mjs`) extends every one of them to testnet's maximum entry lifetime. Any funded account can pay; it uses a throwaway CLI identity, `pinlock-ttl`. The result is recorded in `proofs/testnet.json` under `ttl`.

For the permanent vaults (`persistent`, `persistent_deep`, `warn`, `registry`, `check`), it covers:
- the vault-demo instance and every dependency instance (token SAC, oracle, relay, source);
- the Wasm code of the vault, the oracle v1 and v2, the relay, and the source v1 and v2;
- the vault's Pinlock storage: config, one pin per dependency, and the pinned set (the `persistent` vault predates the pinned set, so it has none);
- the depositor's vault balance and the vault's PLD balance in the token SAC;
- for `registry`: our registry instance and the Registry v0.9.0 Wasm code, the vault's pin of the official `unverified` registry, and its named pins. Not covered: the registries' own name/version storage (internal keys; the official registry isn't ours).

Last extended 2026-12-22 (the original replay vault added): 99 entries across 7 vaults. The replay vault predates the stored pinned set, so it has one entry fewer. The earliest is live until **ledger 9,460,942, about 2027-06-18** at ~5 s per ledger, which covers judging in January with months to spare. Re-run the script after any redeploy. A testnet reset wipes everything regardless.

## Scope

In: everything above.
Not built (on-demand only): role-getter pins in Pinlock (pinning the return value of e.g. `blocklister()`); Pinlock Scan watch mode with alerts (Scan reads on demand).
Out: mainnet deployment of Pinlock (testnet only), any write to mainnet.
