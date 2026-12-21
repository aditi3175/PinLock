# Integrating Pinlock

How a Soroban protocol makes its contract refuse to call dependencies whose code (or, for asset contracts, admin) changed since governance reviewed them. The worked example throughout is [`contracts/vault-demo`](../contracts/vault-demo/src/lib.rs), a vault that depends on a token and a price oracle.

Pinlock is a library, not a contract: its functions run inside your contract, against your contract's storage. Nothing extra is deployed.

## 1. Add the dependency

`Cargo.toml` of your contract:

```toml
[dependencies]
soroban-sdk = "30"
pinlock = { git = "https://github.com/aditi3175/PinLock", rev = "<commit>" }
```

- Pin a `rev` (or a tag). You are adding code that guards your calls, so review the version you take.
- Pinlock is built against **soroban-sdk 30**. Its types (`Address`, `Executable`) must come from the same SDK as yours.
- Build your contract with `stellar contract build` (stellar-cli 30+). soroban-sdk 30 refuses a plain `cargo build` for Wasm.

## 2. Initialise in the constructor

```rust
pub fn __constructor(env: Env, governance: Address, token: Address, oracle: Address, delay: u64)
    -> Result<(), PinlockError>
{
    pinlock::init(&env, governance, delay)?;
    env.storage().instance().set(&DataKey::Token, &token);
    env.storage().instance().set(&DataKey::Oracle, &oracle);
    Ok(())
}
```

- `governance` is whatever already controls your protocol: a multisig account, a DAO or a timelock contract. Every pin change needs its `require_auth()`.
- `delay` is the re-pin and retire notice period, in seconds of ledger time. **It must be at least `MIN_DELAY` (3,600 s, one hour)**: `init` returns `DelayTooShort` (7016) otherwise, so the constructor fails and the contract isn't deployed. **It can't be changed later**, so governance can't shorten its own notice period. The permanent demo vaults use 1 day (86,400 s) on testnet; size it to how long your users need to notice a queued change and leave.
- `init` returns `AlreadyInitialized` (7002) if called twice.

## 3. Expose governance functions

Pinlock's functions are plain Rust, so your contract decides which entry points exist. vault-demo exposes them one-to-one:

```rust
pub fn pin(env: Env, dep: Address) -> Result<PinState, PinlockError> { pinlock::pin(&env, &dep) }
pub fn queue_repin(env: Env, dep: Address, expected: PinState) -> Result<u64, PinlockError> { pinlock::queue_repin(&env, &dep, expected) }
pub fn queue_observed(env: Env, dep: Address) -> Result<Queued, PinlockError> { pinlock::queue_observed(&env, &dep) }
pub fn cancel_repin(env: Env, dep: Address) -> Result<(), PinlockError> { pinlock::cancel_repin(&env, &dep) }
pub fn unpin(env: Env, dep: Address) -> Result<(), PinlockError> { pinlock::unpin(&env, &dep) }
pub fn queue_retire(env: Env, dep: Address) -> Result<u64, PinlockError> { pinlock::queue_retire(&env, &dep) }
pub fn cancel_retire(env: Env, dep: Address) -> Result<(), PinlockError> { pinlock::cancel_retire(&env, &dep) }
pub fn retire(env: Env, dep: Address) -> Result<(), PinlockError> { pinlock::retire(&env, &dep) }
// Read-only, for UIs, monitors and Pinlock Scan:
pub fn get_pin(env: Env, dep: Address) -> Option<pinlock::Pin> { pinlock::get_pin(&env, &dep) }
pub fn pinned(env: Env) -> Vec<Address> { pinlock::pinned(&env) }
pub fn check(env: Env, dep: Address) -> Result<(), PinlockError> { pinlock::check(&env, &dep) }
pub fn config(env: Env) -> Option<pinlock::Config> { pinlock::config(&env) }
```

Exposing `get_pin` and `check` lets Pinlock Scan show each stored pin next to the live value (`npm run scan -- --pins <your contract>`, or the site's `/pins` page).

## 4. Pin from governance

`pin(dep)` reads the dependency's live state and stores it:

| Dependency is | Pinned value |
|---|---|
| a Wasm contract (including CAP-0085 fleet members, resolved) | `Code(wasm_hash)` |
| a Stellar Asset Contract (SAC) | `Sac(admin, admin_executable)`: the SAC's admin address and that admin's code |
| an account or a missing contract | refused (`NotAContract` 7006 / `Missing` 7005) |

vault-demo pins both direct dependencies in one call:

```rust
pub fn pin_all(env: Env) -> Result<(), PinlockError> {
    pinlock::pin(&env, &token_addr(&env))?;
    pinlock::pin(&env, &oracle_addr(&env))?;
    Ok(())
}
```

**Which dependencies to pin:** every contract your guarded calls reach, including the ones your dependencies call. If your oracle B reads its price from C, an upgrade of C changes your deposits even though B's code didn't change. Find them with Pinlock Scan:

```sh
npm run scan -- --pins --testnet CALCXELELS46QW7LATCZJAZSTWKDHOXFYYGHY7VSHXKPWNS6YAX42PP5
```

It prints a dependency tree (contract addresses in instance storage, up to 4 levels) with each pin marked *direct* or *indirect*, the exact value to expect, and what the pins can't see. Then pin the indirect ones too: `pin(C)`.

`pin` is immediate only for a dependency that has **never** been pinned. A second `pin` returns `AlreadyPinned` (7004), and a dependency that was unpinned returns `PreviouslyPinned` (7012) and has to use the delayed re-pin path.

## 5. Guard the calls

Call the check **right before** the dependency call, in the same function. It runs in the same transaction, so nothing can change between "checked" and "called".

```rust
pub fn deposit(env: Env, from: Address, amount: i128) -> Result<i128, VaultError> {
    from.require_auth();
    // ...
    pinlock::require_pinned(&env);   // every pinned dependency, direct and indirect
    let rate: i128 = env.invoke_contract(&orc, &Symbol::new(&env, "rate"), Vec::<Val>::new(&env));
    token::Client::new(&env, &tok).transfer(&from, &env.current_contract_address(), &amount);
    // ...
}
```

| Function | Checks | Use when |
|---|---|---|
| `require(&env, &dep)` | one dependency | the call reaches exactly one pinned contract |
| `require_all(&env, &deps)` | an explicit list, in order | you know exactly which pins a call reaches |
| `require_pinned(&env)` | every pinned dependency | simplest and safest default, including indirect pins |

Each panics with the first failing `PinlockError`, so the whole transaction fails and no state changes. `check`, `check_all` and `check_pinned` return a `Result` instead, if you want to handle a refusal yourself.

`require_pinned` refuses with `NotPinned` (7003) when nothing is pinned yet, so a freshly deployed contract fails closed until governance pins.

**Don't guard exits.** vault-demo's `withdraw` only uses the token's `transfer` and is deliberately unguarded: when a dependency changes, users must still be able to leave.

### Pattern: guard new risk, never liquidations (lending pools)

In a lending pool, a refused oracle read would also stop health checks, liquidations and bad-debt auctions. Positions that become unsafe could then not be closed while governance reviews the change, and the pool could take on bad debt. So refuse only the actions that open new risk at the oracle's prices, and let everything else read prices and report the change:

```rust
pinlock::require(&env, &oracle);         // before a new borrow, a flash loan, or a collateral withdrawal by a user with debt
let changed = pinlock::check(&env, &oracle).is_err(); // before any other price read: if changed, emit PinlockMismatch and go on
```

The cost: until governance re-pins, liquidations run at the changed oracle's prices, so a bad oracle can still liquidate healthy positions; Pinlock here stops new borrowing against those prices, not liquidations. A pool that sets governance (`init`) but hasn't pinned its oracle yet refuses every guarded call with `#7003 NotPinned`, so pin in the same governance step.

The Blend v2 fork does exactly this: `Pool::guard_new_risk` before borrows, flash loans and collateral withdrawals with debt; a `check` that never halts before the first price read, which emits the event (`integrations/README.md`, tests `test_pinlock_changed_oracle_refuses_new_risk_but_not_liquidations`, `…refuses_flash_loans_not_debt_free_withdrawals`, `…still_creates_bad_debt_auctions`). Same idea as "don't guard exits": refuse what adds risk, never what removes it.

## 6. Re-pin after an upgrade

When a dependency upgrades, guarded calls refuse (`CodeChanged` 7007, `AdminChanged` 7008 or `AdminCodeChanged` 7009) until governance accepts the new state **and the delay passes**. There are two paths.

**Proactive (no downtime).** The dependency's team announces the new hash before upgrading. Governance queues it:

```text
queue_repin(dep, Code(<new hash>))    // returns eta = now + delay
```

If the upgrade lands after `eta`, the first `check` that sees the new code promotes the queued pin and calls never stop. Before `eta`, a call that sees the queued state refuses with `RepinPending` (7010). Take the expected value from Pinlock Scan's pin plan.

**Reactive (after an unannounced upgrade).** Calls are already refusing. Governance reviews the new code, then:

```text
queue_observed(dep)                   // queues whatever dep looks like now
```

Calls keep refusing with `RepinPending` until `eta`, then the next `check` promotes the pin and calls resume. This is exactly the testnet replay on the site's `/demo` page (steps 5 and 6).

**Other governance actions:**
- `cancel_repin(dep)` drops a queued re-pin (`NoRepinQueued` 7011 if there is none).
- `unpin(dep)` stops trusting a dependency immediately. Guarded calls then refuse with `NotPinned`, so this is safe without a delay. The dependency **stays in `pinned()`**, so `require_pinned` keeps refusing it until it is re-pinned or retired. Trusting it again requires `queue_repin` plus the full delay: unpin-then-pin can't be used to skip the notice period.

**Retiring a dependency you no longer call.** Say the protocol migrates from oracle A to oracle B. Pin B, then:

```text
queue_retire(A)                       // returns eta = now + delay; A is still checked meanwhile
// ... after eta:
retire(A)                             // A leaves pinned(), its slot is free, require_pinned stops checking it
```

If A should stop being trusted right away too, `unpin(A)` first. Guarded calls then refuse until the retire completes, which is the safe default. A retired dependency gets a permanent marker: `pin(A)` returns `PreviouslyPinned`, and trusting it again takes `queue_repin` plus the full delay (it rejoins the set, refused, as soon as the re-pin is queued). `cancel_retire(A)` drops a queued retire. Each dependency has one queued change at a time: queueing a re-pin replaces a queued retire, and the other way round.

**Pin by name (Stellar Registry).** If a dependency's code is published in a [Stellar Registry](https://github.com/stellar-registry/contracts) contract, pin it by name and version instead of by raw hash:

```text
pin_named(oracle, registry, "my-oracle", "1.0.0")   // pins registry.fetch_hash("my-oracle", "1.0.0"),
                                                    // refuses (NotThatVersion) if oracle isn't running it,
                                                    // and pins the registry contract itself too
repin_named(oracle, "1.1.0")                        // returns true: accepted at once, or false: queued with the delay
get_named(oracle)                                   // { registry, wasm_name, version }
```

`repin_named` is accepted **at once** only when all of these hold: the registry is *managed* (`registry.manager()` is set, so the first publish of every name needed the manager's approval), the registry still matches its own pin, and the dependency's live code is exactly the registry's hash for the new version. Otherwise (the `unverified` registry, which has no manager, or a dependency not upgraded yet) the published hash is queued through the normal delay, like `queue_repin`. A version that isn't published is refused (`NotPublished`); code that isn't any published version never passes `check`. Governance signs every call. Pinlock reads only `fetch_hash` and `manager` (read-only); the registry behaviour it relies on is cited in `contracts/fixtures/wasm/REGISTRY.md`, and the tests run against the exact Wasm the live registry runs.

What the fast path trusts: the registry's code (pinned), its manager (who approves new names) and each name's author (who publishes its versions). The fast path is proven on testnet against our own instance of the unmodified Stellar Registry v0.9.0 contract; on the official registry, the fast path applies to names its manager has approved.

**Warn mode: trying Pinlock without risking a halt.** Each pin has a mode. In **enforce** mode (the default) a changed dependency refuses the call. In **warn** mode the call goes through and Pinlock emits a `PinlockMismatch { dep, expected, observed }` event, once per guarded call, until governance re-pins. Use it to run Pinlock alongside a live protocol and see what would have been refused, then switch to enforce.

```text
pin_warn(oracle)                      // a never-pinned dependency, in warn mode from the start
set_enforce(oracle)                   // immediate: it only adds protection
queue_warn(oracle)                    // enforce -> warn: takes effect at now + delay
mode(oracle)                          // Enforce or Warn, right now
```

Why the asymmetry: switching to warn turns protection off, so it goes through the same delay as a re-pin (`queue_warn`); otherwise governance could disable a pin instantly and let a change through. `pin_warn` is only for a dependency that has never been pinned (nothing was protected before); on any other it returns `AlreadyPinned` or `PreviouslyPinned`. `set_enforce` also drops a queued switch to warn. `unpin` and `retire` reset the mode to enforce. Warn mode only covers a *changed* dependency: an unpinned, missing or non-contract one still refuses, and a re-pin still promotes as usual.

Every state change emits an event (`PinlockPinned`, `PinlockRepinQueued`, `PinlockRepinPromoted`, `PinlockRepinCancelled`, `PinlockUnpinned`, `PinlockRetireQueued`, `PinlockRetireCancelled`, `PinlockRetired`, `PinlockWarnQueued`, `PinlockModeSet`) so monitors and users can see a queued change and leave before it takes effect. Warn-mode mismatches emit `PinlockMismatch`.

## 7. Error codes

Codes start at 7001 so they don't collide with your own `#[contracterror]` codes. A refused transaction shows them as `Error(Contract, #70xx)`.

| Code | Name | Meaning |
|---|---|---|
| 7001 | `NotInitialized` | `init` has not been called |
| 7002 | `AlreadyInitialized` | `init` called twice |
| 7003 | `NotPinned` | no active pin for this dependency (never pinned, unpinned, retired, or nothing pinned at all for `require_pinned`) |
| 7004 | `AlreadyPinned` | `pin` on a dependency with an active pin; use the re-pin path |
| 7005 | `Missing` | the dependency (or its SAC admin) doesn't resolve on the ledger |
| 7006 | `NotAContract` | pin target is an account |
| 7007 | `CodeChanged` | the dependency's Wasm hash differs from the pin |
| 7008 | `AdminChanged` | the SAC's admin address differs from the pin |
| 7009 | `AdminCodeChanged` | same SAC admin address, but the admin's code differs |
| 7010 | `RepinPending` | the new state matches a queued re-pin whose delay hasn't passed |
| 7011 | `NoRepinQueued` | `cancel_repin` with nothing queued |
| 7012 | `PreviouslyPinned` | `pin` on a dependency that was unpinned or retired; use `queue_repin` |
| 7013 | `TooManyPins` | `pin` (or `queue_repin` of a retired dependency) when `MAX_PINS` (16) are already in the pinned set (unpinned ones count until retired) |
| 7014 | `RetirePending` | `retire` before the queued retire's delay has passed |
| 7015 | `NoRetireQueued` | `retire` or `cancel_retire` with no retire queued |
| 7016 | `DelayTooShort` | `init` with a delay under `MIN_DELAY` (3,600 s) |
| 7017 | `NotThatVersion` | `pin_named` / `repin_named`: the dependency's live code isn't the registry's hash for that version |
| 7018 | `NotPublished` | `pin_named` / `repin_named`: the registry has no such name or version |
| 7019 | `NotNamed` | `repin_named` on a dependency not pinned with `pin_named` |

## 8. Cost

Each pinned dependency adds one storage read and one executable lookup per guarded call (plus the SAC `admin()` call and the admin's executable lookup for an asset contract).

- Native test, `check_pinned` alone, host work only: about 141k CPU instructions for 1 pin, 392k for 4, 1.59M for 16.
- Testnet, a whole vault-demo `deposit` with 3 pins (SAC token, oracle, the oracle's source), including the token transfer and the oracle call: a 2,197,678 CPU-instruction limit declared by simulation (out of 100M per transaction), and 825,710 stroops (0.0826 XLM) charged. Tx `d25e0113eaa968dff8e95d1d1d2d10cc9fead7d2acf284eff2e6e73f78220efd`.

`MAX_PINS = 16` bounds the worst case. Pin what your calls reach, not everything Scan finds.

Pinlock's entries live in your contract's persistent storage. When they have under 7 days left, they are extended to 30 days: the config and the pinned set on every read, and a pin whenever it is written or a check of it passes. So a contract that is used stays alive; a contract idle for a month needs its entries restored before the next call.

## 9. Limits

What Pinlock does **not** do:

- **Funds already held.** For an asset contract, a pin protects new calls through your contract (deposits, swaps). It can't stop the asset's admin freezing or clawing back funds your contract already holds: that needs no call from you.
- **Roles inside admin contracts.** A new minter or blocklister stored inside an admin contract changes neither code nor the SAC admin. Pins can't see it. Pinlock Scan shows those roles when you run it; re-run it to see changes (it doesn't monitor continuously).
- **Signer changes on an admin account.** If a SAC's admin is an account, the pin catches a new admin, not a change of that account's signers or thresholds. Scan counts those keys.
- **Re-pointed intermediates.** If B stores C's address and has a setter (`set_source`), B can switch to a different C without any code change. On-chain pins don't see that: every pin still matches, and `require_pinned` lets the call through (test `re_point_through_a_setter_is_not_seen_by_on_chain_pins`). The baseline check (section 10) catches it off-chain: it records the contract addresses each contract in the tree stores in instance storage and fails when one changes. It only sees a re-point when it runs, so schedule it. Scan also flags `set_*`/`update_*` functions on middle contracts. After a re-point, the old child usually stays in your pinned set: `require_pinned` keeps checking it, and Scan lists it as "pinned, no longer reached" (in `/pins` and `--pins`). Review it, and retire it with `queue_retire` → `retire` after the delay if it is no longer used.
- **Dependencies Scan can't see.** Scan only reads instance storage. Contracts passed as call arguments, computed at runtime, or stored in persistent/temporary storage are missed; add them by hand.
- **Over-pinning.** An address in storage may never be called. Pinning it only adds cost (and a refusal if it upgrades).
- **Your own contract's upgrades.** Pinlock pins the contracts yours calls, not your contract. The guards, the pins and the delay all live in your contract's code and storage, so whoever can upgrade your contract can remove them in one upgrade (or change what it calls) with no Pinlock delay. The notice period users get is only as long as your own upgrade path: if your contract is upgradeable, put its upgrade behind a timelock at least as long as `delay` (or make it non-upgradeable). Scan shows who can upgrade your contract: run `npm run scan -- <your contract>`.
- **Behaviour changes through a dependency's own storage.** A pin covers code (and a SAC's admin), not data. An oracle that keeps its code but is fed different prices, or a dependency whose admin changes a parameter (a fee, a rate, a limit, a list), behaves differently while every pin still matches. Pinlock doesn't catch these; review who can change those values (Scan's power table shows the setters it can prove).
- **Governance can't be rotated.** `init` sets governance and the delay once, and nothing in the library changes them. Use an address that can change its own signers: a multisig account or a DAO / governance contract (then rotating the people behind it doesn't touch Pinlock). If you need to replace the governance address itself, that takes an upgrade of your own contract, which is outside Pinlock's delay (see the previous item).
- **Governance itself.** Pinlock gives users a notice period; it doesn't make governance trustworthy. Size `delay` so users can actually react.

## 10. Watch it in CI (Pinlock check)

Pins refuse a changed dependency on-chain; the Pinlock check action tells you in CI first. Take a baseline after your review and commit it:

```sh
npm run scan -- --pins --testnet --baseline .github/pinlock/my-vault.json --update C...
```

```yaml
- uses: aditi3175/PinLock/.github/actions/pinlock-check@main   # pin a release tag or commit SHA
  with:
    contract: C...
    baseline: .github/pinlock/my-vault.json
    network: testnet   # or mainnet
```

The job fails, with a diff in the log and the job summary, when a dependency's code hash, a SAC's admin or admin code, the contract addresses a contract in the tree stores (a re-point), or a role holder Scan found inside a dependency differs from the baseline. On testnet, a relay re-pointed by one `set_source` transaction made the example workflow fail naming the re-point while every on-chain pin still matched (`proofs/testnet.json`, section `repoint`). Baselines taken before re-point detection still work; the output says stored addresses weren't compared until you re-take it. Ledger numbers and stored-pin status are not compared. It only reads (RPC simulation). Put it on a schedule (`on: schedule: - cron: ...`) against your own contract and baseline, since chain state changes without a commit. Our example workflow (`.github/workflows/pinlock-check.yml`) is manual-only because its demo vault was changed on purpose and is expected to fail. After reviewing a change, re-run with `--update` and commit the new baseline.

## 11. Test it like vault-demo

[`contracts/vault-demo/src/test.rs`](../contracts/vault-demo/src/test.rs) uses real Wasm fixtures (`contracts/fixtures/wasm`) so `Address::executable()` and upgrades behave as on-chain:

- deposit works when pins match; is refused (and moves no funds) after an oracle upgrade; withdraw still works;
- re-pin after the delay resumes deposits at the new rate;
- deep dependency: an immutable relay over an upgradeable source refuses with #7007 while `check(relay)` passes, and goes through unnoticed if only the relay is pinned.

Run them with `npm run test:contracts`. The same flow on testnet, with real transactions: `npm run deploy:testnet:deep`, then `npm run verify:live`.
