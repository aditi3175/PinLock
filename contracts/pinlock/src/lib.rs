#![no_std]
//! # Pinlock
//!
//! Pin the code and admin of the contracts you call, and refuse on-chain
//! when they change.
//!
//! A protocol embeds this library, calls [`init`] once (usually from its
//! constructor), [`pin`]s each dependency it has reviewed, and calls
//! [`require`] (or [`check`]) right before it calls that dependency. The
//! check runs in the same transaction as the call, so there is no window
//! between "checked" and "called".
//!
//! **Deep dependencies.** If you call B and B calls C, an upgrade of C changes
//! what your call does even though B's code didn't change. Pin C too (Pinlock
//! Scan's pin plan lists these as *indirect* pins), then guard with
//! [`require_pinned`] (every pinned dependency) or [`require_all`] (an
//! explicit list). Up to [`MAX_PINS`] dependencies can be pinned.
//!
//! What is pinned depends on what the dependency is:
//!
//! | `Address::executable()` | Pinned value |
//! |---|---|
//! | `Wasm(hash)` (incl. CAP-0085 fleet members, resolved) | [`PinState::Code`] |
//! | `StellarAsset` (SAC) | [`PinState::Sac`]: the SAC's `admin()` address and that admin's executable |
//! | `Account` / missing | refused at pin time |
//!
//! Re-pinning goes through a governance address and a fixed delay, so a
//! normal upgrade does not brick the protocol and a compromised governance
//! key cannot swap in new code instantly. See `ARCHITECTURE.md` for rules.
//!
//! Pinlock does **not** see role changes stored inside an admin contract
//! (e.g. a new minter or blocklister) or signer changes on an admin
//! account. Pinlock Scan covers those off-chain.
//!
//! Error codes start at 7001 so they don't collide with the integrator's
//! own `#[contracterror]` codes.

use soroban_sdk::{
    contracterror, contractevent, contracttype, panic_with_error, Address, BytesN, Env,
    Executable, Symbol, Val, Vec,
};

/// Errors returned by Pinlock. Codes 7001+ to stay clear of integrator codes.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum PinlockError {
    /// R1: [`init`] has not been called.
    NotInitialized = 7001,
    /// [`init`] was called twice.
    AlreadyInitialized = 7002,
    /// R2: the dependency has no pin.
    NotPinned = 7003,
    /// [`pin`] on a dependency that already has one. Use the re-pin path.
    AlreadyPinned = 7004,
    /// R3: the dependency (or its SAC admin) does not resolve on the ledger.
    Missing = 7005,
    /// Pin target is an account, not a contract.
    NotAContract = 7006,
    /// R7: the dependency's Wasm hash differs from the pin.
    CodeChanged = 7007,
    /// R8: the SAC's admin address differs from the pin.
    AdminChanged = 7008,
    /// R9: same SAC admin address, but the admin's code differs.
    AdminCodeChanged = 7009,
    /// R6: the observed state matches a queued re-pin whose delay has not passed.
    RepinPending = 7010,
    /// [`cancel_repin`] with nothing queued.
    NoRepinQueued = 7011,
    /// [`pin`] on a dependency that was pinned before and then unpinned.
    /// Re-pinning it must go through [`queue_repin`] and wait out the delay.
    PreviouslyPinned = 7012,
    /// [`pin`] when [`MAX_PINS`] dependencies are already pinned.
    TooManyPins = 7013,
}

/// Most dependencies one contract can pin. Bounds the cost of
/// [`require_pinned`]: every guarded call checks each pinned dependency.
pub const MAX_PINS: u32 = 16;

/// What Pinlock expects a dependency to look like.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum PinState {
    /// Wasm contract: its (resolved) code hash.
    Code(BytesN<32>),
    /// Stellar Asset Contract: its admin address and that admin's executable.
    Sac(Address, Executable),
}

/// A re-pin waiting for its delay to pass.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Queued {
    pub state: PinState,
    /// Ledger timestamp (seconds) from which `state` is accepted.
    pub eta: u64,
}

/// Queued re-pin slot. (An enum rather than `Option<Queued>`: contract
/// types can't hold an optional struct field.)
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum NextPin {
    None,
    Queued(Queued),
}

impl NextPin {
    pub fn is_none(&self) -> bool {
        matches!(self, NextPin::None)
    }
    pub fn is_some(&self) -> bool {
        !self.is_none()
    }
}

/// Whether a pin is in force. `Unpinned` is a permanent marker: once a
/// dependency has been pinned, it can only be trusted again through the
/// delayed re-pin path, never by an immediate [`pin`].
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum PinStatus {
    Active,
    /// Ledger timestamp of the [`unpin`].
    Unpinned(u64),
}

/// The stored pin for one dependency.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pin {
    /// Last accepted state. Kept after [`unpin`] for the record, but not
    /// accepted while `status` is `Unpinned`.
    pub current: PinState,
    pub next: NextPin,
    pub status: PinStatus,
}

impl Pin {
    pub fn is_active(&self) -> bool {
        matches!(self.status, PinStatus::Active)
    }
}

/// Pinlock configuration, fixed at [`init`].
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// Who may pin, queue, cancel and unpin. A multisig account, DAO or
    /// timelock contract: whatever the protocol already trusts.
    pub governance: Address,
    /// Seconds between queueing a re-pin and it being accepted. Cannot be
    /// changed after init, so governance cannot shorten its own notice period.
    pub delay: u64,
}

/// Storage keys. Prefixed `Pinlock*` to avoid clashing with integrator keys.
#[contracttype]
#[derive(Clone)]
enum PinlockKey {
    PinlockCfg,
    PinlockPin(Address),
    /// Every dependency ever pinned, in pin order (unpinned ones stay listed).
    PinlockSet,
}

// ~5s ledgers: extend to 30 days when under 7 days left.
const TTL_THRESHOLD: u32 = 7 * 17_280;
const TTL_EXTEND: u32 = 30 * 17_280;

// ---------- events ----------

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockPinned {
    #[topic]
    pub dep: Address,
    pub state: PinState,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockRepinQueued {
    #[topic]
    pub dep: Address,
    pub state: PinState,
    pub eta: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockRepinPromoted {
    #[topic]
    pub dep: Address,
    pub state: PinState,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockRepinCancelled {
    #[topic]
    pub dep: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockUnpinned {
    #[topic]
    pub dep: Address,
}

// ---------- storage helpers ----------

fn load_cfg(env: &Env) -> Result<Config, PinlockError> {
    let key = PinlockKey::PinlockCfg;
    let cfg: Config = env
        .storage()
        .persistent()
        .get(&key)
        .ok_or(PinlockError::NotInitialized)?;
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
    Ok(cfg)
}

fn load_pin(env: &Env, dep: &Address) -> Option<Pin> {
    env.storage().persistent().get(&PinlockKey::PinlockPin(dep.clone()))
}

fn save_pin(env: &Env, dep: &Address, pin: &Pin) {
    let key = PinlockKey::PinlockPin(dep.clone());
    env.storage().persistent().set(&key, pin);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
}

fn load_set(env: &Env) -> Vec<Address> {
    let key = PinlockKey::PinlockSet;
    match env.storage().persistent().get::<_, Vec<Address>>(&key) {
        Some(set) => {
            // Read on every require_pinned: keep it alive like the pins it lists.
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
            set
        }
        None => Vec::new(env),
    }
}

fn save_set(env: &Env, set: &Vec<Address>) {
    let key = PinlockKey::PinlockSet;
    env.storage().persistent().set(&key, set);
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
}

/// Load config and require governance auth.
fn governed(env: &Env) -> Result<Config, PinlockError> {
    let cfg = load_cfg(env)?;
    cfg.governance.require_auth();
    Ok(cfg)
}

// ---------- public API ----------

/// Set governance and the re-pin delay. Call once, from the integrator's
/// constructor or its own admin-gated init.
pub fn init(env: &Env, governance: Address, delay: u64) -> Result<(), PinlockError> {
    let key = PinlockKey::PinlockCfg;
    if env.storage().persistent().has(&key) {
        return Err(PinlockError::AlreadyInitialized);
    }
    env.storage()
        .persistent()
        .set(&key, &Config { governance, delay });
    env.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
    Ok(())
}

/// Current config, if initialised.
pub fn config(env: &Env) -> Option<Config> {
    env.storage().persistent().get(&PinlockKey::PinlockCfg)
}

/// Every dependency this contract has pinned, in pin order. Unpinned
/// dependencies stay in the list (an unpin means "refuse", not "stop
/// checking"), so [`require_pinned`] keeps refusing them until a delayed
/// re-pin re-activates them.
pub fn pinned(env: &Env) -> Vec<Address> {
    load_set(env)
}

/// The stored pin for `dep`, if any.
pub fn get_pin(env: &Env, dep: &Address) -> Option<Pin> {
    load_pin(env, dep)
}

/// Read what `dep` looks like on the ledger right now.
pub fn observe(env: &Env, dep: &Address) -> Result<PinState, PinlockError> {
    match dep.executable() {
        None => Err(PinlockError::Missing),
        Some(Executable::Account) => Err(PinlockError::NotAContract),
        Some(Executable::Wasm(hash)) => Ok(PinState::Code(hash)),
        Some(Executable::StellarAsset) => {
            let admin: Address =
                env.invoke_contract(dep, &Symbol::new(env, "admin"), Vec::<Val>::new(env));
            let exec = admin.executable().ok_or(PinlockError::Missing)?;
            Ok(PinState::Sac(admin, exec))
        }
    }
}

/// First pin for `dep`, taken from its live state. Governance only.
/// Immediate only for a dependency that has **never** been pinned: nothing
/// was trusted before, so there is nothing to protect. A dependency that was
/// unpinned returns `PreviouslyPinned` and must use [`queue_repin`], so
/// `unpin` + `pin` cannot be used to skip the delay.
pub fn pin(env: &Env, dep: &Address) -> Result<PinState, PinlockError> {
    governed(env)?;
    if let Some(p) = load_pin(env, dep) {
        return Err(if p.is_active() {
            PinlockError::AlreadyPinned
        } else {
            PinlockError::PreviouslyPinned
        });
    }
    let mut set = load_set(env);
    if set.len() >= MAX_PINS {
        return Err(PinlockError::TooManyPins);
    }
    let state = observe(env, dep)?;
    set.push_back(dep.clone());
    save_set(env, &set);
    save_pin(
        env,
        dep,
        &Pin {
            current: state.clone(),
            next: NextPin::None,
            status: PinStatus::Active,
        },
    );
    PinlockPinned {
        dep: dep.clone(),
        state: state.clone(),
    }
    .publish(env);
    Ok(state)
}

/// Proactive path: accept `expected` for `dep` once `delay` has passed.
/// Use when the dependency team announces the new hash/admin in advance;
/// if the upgrade lands after the delay, calls never stop. Replaces any
/// previously queued re-pin. Also the only way to re-activate an unpinned
/// dependency. Governance only. Returns the eta.
pub fn queue_repin(env: &Env, dep: &Address, expected: PinState) -> Result<u64, PinlockError> {
    let cfg = governed(env)?;
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?;
    let eta = env.ledger().timestamp().saturating_add(cfg.delay);
    p.next = NextPin::Queued(Queued {
        state: expected.clone(),
        eta,
    });
    save_pin(env, dep, &p);
    PinlockRepinQueued {
        dep: dep.clone(),
        state: expected,
        eta,
    }
    .publish(env);
    Ok(eta)
}

/// Reactive path: queue whatever `dep` looks like right now. Calls stay
/// refused until the delay passes. Governance only.
pub fn queue_observed(env: &Env, dep: &Address) -> Result<Queued, PinlockError> {
    let state = observe(env, dep)?;
    let eta = queue_repin(env, dep, state.clone())?;
    Ok(Queued { state, eta })
}

/// Drop a queued re-pin. Governance only.
pub fn cancel_repin(env: &Env, dep: &Address) -> Result<(), PinlockError> {
    governed(env)?;
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?;
    if p.next.is_none() {
        return Err(PinlockError::NoRepinQueued);
    }
    p.next = NextPin::None;
    save_pin(env, dep, &p);
    PinlockRepinCancelled { dep: dep.clone() }.publish(env);
    Ok(())
}

/// Stop trusting `dep`. Calls through Pinlock then refuse with `NotPinned`,
/// so this is safe to do without a delay. Leaves an `Unpinned` marker and
/// drops any queued re-pin: trusting `dep` again needs [`queue_repin`] and
/// the full delay. Governance only.
pub fn unpin(env: &Env, dep: &Address) -> Result<(), PinlockError> {
    governed(env)?;
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?;
    if !p.is_active() {
        return Err(PinlockError::NotPinned);
    }
    p.status = PinStatus::Unpinned(env.ledger().timestamp());
    p.next = NextPin::None;
    save_pin(env, dep, &p);
    PinlockUnpinned { dep: dep.clone() }.publish(env);
    Ok(())
}

/// Classify a mismatch between the pinned and observed state.
fn mismatch(pinned: &PinState, observed: &PinState) -> PinlockError {
    match (pinned, observed) {
        (PinState::Sac(a, _), PinState::Sac(b, _)) if a != b => PinlockError::AdminChanged,
        (PinState::Sac(_, _), PinState::Sac(_, _)) => PinlockError::AdminCodeChanged,
        _ => PinlockError::CodeChanged,
    }
}

/// Check `dep` against its pin. Rules R1–R9 from `ARCHITECTURE.md`.
/// On R5 (queued re-pin matched after its delay) the queued state is
/// promoted to current, so this writes storage in that case.
pub fn check(env: &Env, dep: &Address) -> Result<(), PinlockError> {
    load_cfg(env)?; // R1
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?; // R2
    let active = p.is_active();
    if !active && p.next.is_none() {
        return Err(PinlockError::NotPinned); // R2: unpinned, nothing queued
    }
    let observed = match observe(env, dep) {
        Ok(s) => s,
        Err(PinlockError::NotAContract) => return Err(PinlockError::Missing),
        Err(e) => return Err(e), // R3
    };

    if active && observed == p.current {
        // R4
        env.storage()
            .persistent()
            .extend_ttl(&PinlockKey::PinlockPin(dep.clone()), TTL_THRESHOLD, TTL_EXTEND);
        return Ok(());
    }

    if let NextPin::Queued(q) = &p.next {
        if q.state == observed {
            if env.ledger().timestamp() < q.eta {
                return Err(PinlockError::RepinPending); // R6
            }
            // R5: promote (re-activates an unpinned dependency too)
            p.current = observed.clone();
            p.next = NextPin::None;
            p.status = PinStatus::Active;
            save_pin(env, dep, &p);
            PinlockRepinPromoted {
                dep: dep.clone(),
                state: observed,
            }
            .publish(env);
            return Ok(());
        }
    }

    if !active {
        return Err(PinlockError::NotPinned); // R2: unpinned, queue doesn't match
    }
    Err(mismatch(&p.current, &observed)) // R7 / R8 / R9
}

/// [`check`], panicking with the [`PinlockError`] on refusal. Call this right
/// before calling `dep`.
pub fn require(env: &Env, dep: &Address) {
    if let Err(e) = check(env, dep) {
        panic_with_error!(env, e);
    }
}

/// [`check`] each of `deps`, in order; the first refusal is returned.
pub fn check_all(env: &Env, deps: &Vec<Address>) -> Result<(), PinlockError> {
    for dep in deps.iter() {
        check(env, &dep)?;
    }
    Ok(())
}

/// [`require`] each of `deps`: use when you know which direct and indirect
/// dependencies a call reaches (e.g. the oracle and the price source it reads).
pub fn require_all(env: &Env, deps: &Vec<Address>) {
    if let Err(e) = check_all(env, deps) {
        panic_with_error!(env, e);
    }
}

/// [`check`] every pinned dependency (see [`pinned`]). Refuses with
/// `NotPinned` when nothing is pinned yet, so a fresh contract fails closed.
pub fn check_pinned(env: &Env) -> Result<(), PinlockError> {
    load_cfg(env)?;
    let set = load_set(env);
    if set.is_empty() {
        return Err(PinlockError::NotPinned);
    }
    check_all(env, &set)
}

/// [`check_pinned`], panicking on refusal: one line before a sensitive call
/// that may reach any pinned dependency, direct or indirect.
pub fn require_pinned(env: &Env) {
    if let Err(e) = check_pinned(env) {
        panic_with_error!(env, e);
    }
}

#[cfg(test)]
mod test;
