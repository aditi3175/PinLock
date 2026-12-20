# Pinlock: architecture

Status: locked 2026-12-17. Deadline 2026-12-29 20:00 UTC.
Replaces Keyring + Tripwire from `PLAN.md`. Keyring's scope carries over as Pinlock Scan; Tripwire is dropped.

## One line

Pinlock: your Soroban contract refuses to call a dependency, even a deep one, that changed since you reviewed it.

It has two parts:
- **The Pinlock library** (on-chain, crate `pinlock`): lets a Soroban contract refuse, in the same transaction, to call a dependency whose code or admin has changed since it was reviewed.
- **Pinlock Scan** (companion tool, off-chain): who can change a Stellar asset or contract, and how many keys that takes.

Pinlock Scan finds the risk. The library enforces the pins. Pinlock Scan also covers what the library can't see.

## Evidence this design rests on

| Claim | Where it was checked |
|---|---|
| A contract can read another contract's current Wasm hash (`Address::executable()`) | testnet, `spikes/executable/RESULTS.md` part 1 |
| CAP-0085 fleet re-points show up as a new resolved hash | same, part 1 |
| SACs report only `StellarAsset`. Their code never changes | same, part 1 |
| A contract can read a SAC's admin (`admin()`) and that admin's hash in the same tx | same, part 2 |
| Pinning the admin address is needed, not just the hash (B ran the same code as A) | same, part 2 |

## Components

```
                 mainnet / testnet RPC
                        │
     ┌──────────────────┴──────────────────┐
     │                                     │
 Pinlock Scan (TypeScript, off-chain)       Pinlock (Rust, on-chain)
 ─────────────────────────────         ─────────────────────
 packages/core                         contracts/pinlock          library crate
   resolve  asset → SAC → admin          pin / check / re-pin   embedded by protocols
            → roles → keys               refuses with typed errors
   prove    simulate (recording auth)  contracts/vault-demo    example integrator
            → which addresses must sign  deposit() guarded by Pinlock
   keys     signer weights/thresholds  contracts/fixtures      dep v1/v2, sacadmin v1/v2,
            → "N keys can do X"                                 fleet manager (tests + demo)
   roles    flags powers held in
            role storage (no pin can
            see them)
   pinplan  emit the Pinlock pins a
            protocol should set
 apps/cli   pinlock scan <asset|contract>
 apps/web   Next.js, read-only
```

### Pinlock Scan (off-chain)

Input: an asset code:issuer, a SAC address, or any contract address.

2. **prove**: for each power (upgrade, mint, clawback, freeze/blocklist, set_admin, role grant), build the call and simulate it in recording-auth mode. The addresses that must sign come from the simulation, not from guessing. A failed simulation is reported as "not proven", never as safe.
3. **keys**: for each signing address that is an account, read signers and thresholds from Horizon. Output: "N of M keys", with weights.
4. **roles**: flag powers that live in role storage, such as minter, blocklister, pauser, operator. These change without any code or admin change, so **library pins can't see them**. Pinlock Scan says so explicitly on every such row.
5. **pinplan**: for a contract the user integrates, output the Pinlock pins to set: `Code(hash)` for Wasm dependencies and `Sac(admin, admin_exec)` for SAC tokens, plus the role rows that Pinlock won't cover.

Output: JSON (the source of truth), rendered by the CLI and the web app. Every row carries the ledger number and the RPC call that produced it, so `npm run verify` can recompute it.

The tone rules from `PLAN.md` apply: "1 on-chain key", "may be by design / disclosed", and no claim without a proof row.

### Pinlock (on-chain)

A `no_std` Rust library crate. A protocol embeds it, keeps Pinlock's state in its own storage, and calls `pinlock::require(&env, &dep)` before calling a dependency.

**Pin state** (per dependency address):

| Dependency kind (from `executable()`) | Pinned value |
|---|---|
| Wasm contract (incl. CAP-0085 fleet member) | `Code(wasm_hash)` |
| Stellar Asset Contract | `Sac(admin_address, admin_executable)` |
| Account / missing | refused at pin time |

**Rules**, in the order `check` applies them:

| # | Situation | Result |
|---|---|---|
| R1 | Pinlock not initialised | `NotInitialized` |
| R2 | dependency never pinned, or unpinned / retired with no matching re-pin | `NotPinned` |
| R3 | dependency no longer resolves | `Missing` |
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
- 16 pins look affordable on that evidence, so the cap stays at 16 for now. The cap bounds worst-case cost; it isn't a hard host limit.

`delay` is set once at init (seconds, ledger timestamp) and must be at least `MIN_DELAY` = 3,600 s (one hour); a shorter one is refused with `DelayTooShort` (7016), so a contract can't be deployed with a notice period nobody could react to. In v1 it can't be changed. That's deliberate, so that governance can't shorten its own notice period.

**Why a delay at all:** without one, a compromised governance key could re-pin to malicious code instantly, and the pin would add nothing. The delay gives users time to see a queued re-pin and leave.

**Pin by name** (Stellar Registry): `pin_named(dep, registry, wasm_name, version)` pins `registry.fetch_hash(wasm_name, Some(version))` (refusing `NotThatVersion` 7017 if `dep` isn't running it, `NotPublished` 7018 if it isn't published) and pins the registry contract too. `repin_named(dep, new_version)` promotes at once only if `registry.manager()` is set, the registry still matches its pin and `dep`'s live code is the new version's hash; otherwise it queues that hash like `queue_repin`. `NotNamed` 7019 for a dependency not pinned by name. The check on every guarded call is unchanged: no registry call on the hot path. Fixture and cited Registry behaviour: `contracts/fixtures/wasm/REGISTRY.md`.

**Warn mode** (per pin): `Enforce` (default) refuses a mismatch (R6–R9); `Warn` lets the call through and emits `PinlockMismatch { dep, expected, observed }`. `pin_warn(dep)` (never-pinned only) and `set_enforce(dep)` are immediate; `queue_warn(dep)` stores `EnforceUntil(now + delay)`, so turning protection off can't skip the delay. `unpin`/`retire` reset to `Enforce`. R2, R3 (missing / not a contract) and R5 (promotion) are unchanged in warn mode.

**Events** (first topic is the snake-case name, e.g. `pinlock_pinned`; second is `dep`): `PinlockPinned`, `PinlockRepinQueued`, `PinlockRepinPromoted`, `PinlockRepinCancelled`, `PinlockUnpinned`, `PinlockRetireQueued`, `PinlockRetireCancelled`, `PinlockRetired`, `PinlockWarnQueued`, `PinlockModeSet`, `PinlockMismatch`.

**What Pinlock does not do (stated in README and pitch):**
- It protects calls made **through** the integrating contract. It doesn't stop an upgraded token or admin from freezing or clawing back funds already sitting in the pool, because that needs no call from the pool.
- It doesn't see role changes stored inside an admin contract (new minter, new blocklister). Pinlock Scan covers those, off-chain.
- It doesn't see signer changes on an admin **account** (`exec = Account`). Pinlock Scan covers those too.
- Cost: one `executable()` lookup per check, plus one `admin()` call for SAC pins.
- **Integrator caveat:** the protocol's own upgrade path, and any admin function that changes which dependency addresses it calls, needs a delay at least as long as the Pinlock delay. Otherwise governance could skip Pinlock by upgrading the protocol, or by pointing it at a fresh, never-pinned address that `pin` accepts immediately.

## Repo layout

```
StellarFullOrbit/
├─ ARCHITECTURE.md   PLAN.md   README.md (Dec 26)
├─ Cargo.toml                  workspace
├─ contracts/
│  ├─ pinlock/                    library + tests  (testdata/*.wasm = built fixtures)
│  ├─ fixtures/{dep,sacadmin,manager}/   test-only contracts, no auth on purpose
│  └─ vault-demo/              example integrator (Dec 18)
├─ packages/core/              Pinlock Scan TS core (Dec 19–22)
├─ apps/cli/   apps/web/
├─ scripts/                    build-fixtures, testnet demo replay
├─ research/                   mainnet scripts + snapshots (existing)
└─ spikes/executable/          the two spikes (existing, frozen)
```

## `npm run verify`

One command a judge can run. It grows during the week:

1. `cargo test -p pinlock`: every rule R1–R9 plus the governance paths (Day 1).
2. `cargo test -p vault-demo` (Dec 18).
3. Pinlock Scan unit tests on recorded RPC fixtures (offline, deterministic).
4. `verify:live` (optional, needs network): re-runs the mainnet proofs and diffs them against the committed snapshot. It prints which numbers moved and doesn't fail on drift.

## Testnet entry lifetimes

Everything the permanent demos read lives in TTL'd ledger entries. `npm run extend:ttl` (`scripts/extend-ttl.mjs`) extends every one of them to testnet's maximum (`max_entry_ttl` 3,110,400 ledgers). Any funded account can pay; it uses a throwaway CLI identity, `pinlock-ttl`. The result is recorded in `proofs/testnet.json` under `ttl`.

For the permanent vaults (`persistent`, `persistent_deep`, `warn`, `registry`, `check`), it covers:
- the vault-demo instance and every dependency instance (token SAC, oracle, relay, source);
- the Wasm code of the vault, the oracle v1 and v2, the relay, and the source v1 and v2;
- the vault's Pinlock storage: config, one pin per dependency, and the pinned set (the `persistent` vault predates the pinned set, so it has none);
- the depositor's vault balance and the vault's PLD balance in the token SAC;
- for `registry`: our registry instance and the Registry v0.9.0 Wasm code, the vault's pin of the official `unverified` registry, and its named pins. Not covered: the registries' own name/version storage (internal keys; the official registry isn't ours).

Extended 2026-12-20: 26 entries at ledger 6,350,595, the warn vault's 12 (`--sections warn`) at ledger 6,352,762, and the registry and check vaults' 34 (`--sections registry,check`) at ledger 6,353,754. The earliest is live until **ledger 9,460,942, about 2027-06-18** at ~5 s per ledger. That covers judging in January with months to spare. Re-run the script after any redeploy. A testnet reset wipes everything regardless.

## Scope

In: everything above.
Backlog, only if we're ahead by Dec 25: role-getter pins in Pinlock (pin the return value of e.g. `blocklister()`); Pinlock Scan watch mode with alerts (not built: Scan reads on demand).
Out: Tripwire exits, keeper bounty, swap routes, mainnet deployment of Pinlock (testnet only), any write to mainnet.

## Day plan

| Day | Work | Done when |
|---|---|---|
| Wed Dec 17 | This doc. Pinlock library + fixtures + tests. Draft the dev message. | `cargo test -p pinlock` green |
| Thu Dec 18 | `vault-demo` + testnet replay script: deposit ok → upgrade → refused, with a tx link for each (submit without simulation-gating for the failure). | script prints 3 tx links |
| Fri Dec 19 | **Post the dev message.** Pinlock Scan `resolve` + adapters. | asset G, asset A, USDY resolve to roles |
| Sun Dec 21 | Pinlock Scan `roles` + `pinplan` + CLI. | `pinlock scan asset A` prints the full table |
| Mon Dec 22 | Fold in developer feedback. Recorded fixtures for offline tests. | `npm run verify` offline green |
| Tue–Wed Dec 23–24 | Web app (read-only): asset page, contract page, "pins for this contract". | deployed preview |
| Thu Dec 25 | Freeze features. Backlog only if everything above is done. | |
| Fri Dec 26 | README, threat-model section, judge 60-second path. | |
| Sat Dec 27 | Demo video. | |
| Sun Dec 28 | Re-read mainnet numbers, final verify, buffer. | |
| Mon Dec 29 | Submit by 12:00 UTC (8h margin). | |
