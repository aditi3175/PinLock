#![no_std]
//! # Pinlock
//!
//! Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even
//! several levels deep. Pinlock makes it refuse until you review. (Companion tool: Pinlock Scan, which shows
//! who can change a contract and plans which dependencies to pin.)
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
//! Re-pinning goes through a governance address and a fixed delay (at least
//! [`MIN_DELAY`]), so a normal upgrade does not brick the protocol and a
//! compromised governance key cannot swap in new code instantly. See
//! `ARCHITECTURE.md` for rules.
//!
//! **Warn mode** (per dependency) lets a protocol try Pinlock without
//! risking a halt: a changed dependency doesn't refuse the call, it emits a
//! [`PinlockMismatch`] event and lets it through. Switching to
//! [`PinMode::Enforce`] is immediate ([`set_enforce`]); switching an enforced
//! pin to warn goes through the delay ([`queue_warn`]), so governance can't
//! turn protection off instantly. [`pin_warn`] starts a never-pinned
//! dependency in warn mode (nothing was protected before).
//!
//! **Retiring a dependency** you no longer call (e.g. after migrating to a new
//! oracle) also goes through the delay: [`queue_retire`], then [`retire`] once
//! it has passed. A retired dependency leaves the pinned set (freeing its
//! slot), so [`require_pinned`] stops checking it; trusting it again needs
//! [`queue_repin`] and the full delay.
//!
//! Pinlock does **not** see role changes stored inside an admin contract
//! (e.g. a new minter or blocklister) or signer changes on an admin
//! account. Pinlock Scan shows those off-chain when you run it.
//!
//! Error codes start at 7001 so they don't collide with the integrator's
//! own `#[contracterror]` codes.

use soroban_sdk::{
    contracterror, contractevent, contracttype, panic_with_error, Address, BytesN, Env,
    Executable, IntoVal, String, Symbol, Val, Vec,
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
    /// [`pin`] (or re-activating a retired dependency) when [`MAX_PINS`]
    /// dependencies are already in the pinned set.
    TooManyPins = 7013,
    /// [`retire`] before the queued retire's delay has passed.
    RetirePending = 7014,
    /// [`retire`] or [`cancel_retire`] with no retire queued.
    NoRetireQueued = 7015,
    /// [`init`] with a delay shorter than [`MIN_DELAY`].
    DelayTooShort = 7016,
    /// [`pin_named`] / [`repin_named`]: the dependency's live code is not the
    /// registry's hash for that name and version.
    NotThatVersion = 7017,
    /// [`pin_named`] / [`repin_named`]: the registry has no such name or version
    /// (its `fetch_hash` failed).
    NotPublished = 7018,
    /// [`repin_named`] on a dependency that wasn't pinned with [`pin_named`].
    NotNamed = 7019,
}

/// Most dependencies one contract can pin. Bounds the cost of
/// [`require_pinned`]: every guarded call checks each pinned dependency.
pub const MAX_PINS: u32 = 16;

/// Shortest re-pin / retire delay [`init`] accepts, in seconds (1 hour).
/// A shorter notice period gives users no realistic time to react.
pub const MIN_DELAY: u64 = 3_600;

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

/// The one queued change for a dependency: a re-pin or a retire. Queueing
/// either replaces the other. (An enum rather than `Option<Queued>`: contract
/// types can't hold an optional struct field.)
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum NextPin {
    None,
    Queued(Queued),
    /// Retire queued: [`retire`] may remove the dependency from the pinned
    /// set from this ledger timestamp (seconds) on.
    Retire(u64),
}

impl NextPin {
    pub fn is_none(&self) -> bool {
        matches!(self, NextPin::None)
    }
    pub fn is_some(&self) -> bool {
        !self.is_none()
    }
}

/// Whether a pin is in force. `Unpinned` and `Retired` are permanent
/// markers: once a dependency has been pinned, it can only be trusted again
/// through the delayed re-pin path, never by an immediate [`pin`].
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum PinStatus {
    Active,
    /// Ledger timestamp of the [`unpin`]. Still in the pinned set, so
    /// [`require_pinned`] refuses it.
    Unpinned(u64),
    /// Ledger timestamp of the [`retire`]. No longer in the pinned set.
    Retired(u64),
}

/// What a guarded call does when the dependency doesn't match its pin.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum PinMode {
    /// Refuse the call (the default).
    Enforce,
    /// Let the call through and emit [`PinlockMismatch`].
    Warn,
    /// Enforce until this ledger timestamp (seconds), then warn: a switch to
    /// warn queued by [`queue_warn`], waiting out the delay.
    EnforceUntil(u64),
}

impl PinMode {
    /// Whether mismatches only warn at ledger time `now`.
    pub fn warns_at(&self, now: u64) -> bool {
        match self {
            PinMode::Enforce => false,
            PinMode::Warn => true,
            PinMode::EnforceUntil(eta) => now >= *eta,
        }
    }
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
    /// Enforce (refuse) or warn (emit [`PinlockMismatch`]) on a mismatch.
    pub mode: PinMode,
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
    /// Pinned dependencies, in pin order (unpinned ones stay listed until
    /// retired).
    PinlockSet,
    PinlockNamed(Address),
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

/// A pin made by name through a Stellar Registry contract ([`pin_named`]).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NamedPin {
    /// The registry contract `fetch_hash` was read from (itself pinned).
    pub registry: Address,
    pub wasm_name: String,
    /// The version most recently pinned, or queued, by name.
    pub version: String,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockNamedPinned {
    #[topic]
    pub dep: Address,
    pub registry: Address,
    pub wasm_name: String,
    pub version: String,
}

/// [`repin_named`]: `fast` is true when accepted at once (managed registry,
/// live code already that version), false when queued with the delay.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockRepinNamed {
    #[topic]
    pub dep: Address,
    pub version: String,
    pub fast: bool,
}

/// A warn-mode dependency didn't match its pin; the call went through.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockMismatch {
    #[topic]
    pub dep: Address,
    pub expected: PinState,
    pub observed: PinState,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockWarnQueued {
    #[topic]
    pub dep: Address,
    pub eta: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockModeSet {
    #[topic]
    pub dep: Address,
    pub mode: PinMode,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockRetireQueued {
    #[topic]
    pub dep: Address,
    pub eta: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockRetireCancelled {
    #[topic]
    pub dep: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PinlockRetired {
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

/// Set governance and the re-pin / retire delay (seconds, at least
/// [`MIN_DELAY`]). Call once, from the integrator's constructor or its own
/// admin-gated init. Neither can be changed later.
pub fn init(env: &Env, governance: Address, delay: u64) -> Result<(), PinlockError> {
    let key = PinlockKey::PinlockCfg;
    if env.storage().persistent().has(&key) {
        return Err(PinlockError::AlreadyInitialized);
    }
    if delay < MIN_DELAY {
        return Err(PinlockError::DelayTooShort);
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

/// Every dependency in the pinned set, in pin order. Unpinned dependencies
/// stay in the list (an unpin means "refuse", not "stop checking"), so
/// [`require_pinned`] keeps refusing them until a delayed re-pin re-activates
/// them or a delayed [`retire`] removes them.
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
    pin_with_mode(env, dep, PinMode::Enforce)
}

/// [`pin`], but in warn mode from the start: a later change of `dep` emits
/// [`PinlockMismatch`] instead of refusing. Only for a dependency that has
/// never been pinned (nothing was protected before, so this removes no
/// protection). Governance only.
pub fn pin_warn(env: &Env, dep: &Address) -> Result<PinState, PinlockError> {
    pin_with_mode(env, dep, PinMode::Warn)
}

fn pin_with_mode(env: &Env, dep: &Address, mode: PinMode) -> Result<PinState, PinlockError> {
    governed(env)?;
    pin_unchecked(env, dep, mode)
}

/// [`pin`] without the governance check (callers have done it).
fn pin_unchecked(env: &Env, dep: &Address, mode: PinMode) -> Result<PinState, PinlockError> {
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
            mode: mode.clone(),
        },
    );
    if mode != PinMode::Enforce {
        PinlockModeSet { dep: dep.clone(), mode }.publish(env);
    }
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
/// previously queued re-pin or retire. Also the only way to re-activate an
/// unpinned or retired dependency (a retired one rejoins the pinned set now,
/// refused until the re-pin is promoted). Governance only. Returns the eta.
pub fn queue_repin(env: &Env, dep: &Address, expected: PinState) -> Result<u64, PinlockError> {
    let cfg = governed(env)?;
    queue_unchecked(env, &cfg, dep, expected)
}

/// [`queue_repin`] without the governance check (callers have done it).
fn queue_unchecked(env: &Env, cfg: &Config, dep: &Address, expected: PinState) -> Result<u64, PinlockError> {
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?;
    if let PinStatus::Retired(_) = p.status {
        let mut set = load_set(env);
        if set.len() >= MAX_PINS {
            return Err(PinlockError::TooManyPins);
        }
        set.push_back(dep.clone());
        save_set(env, &set);
        p.status = PinStatus::Unpinned(env.ledger().timestamp());
    }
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
    if !matches!(p.next, NextPin::Queued(_)) {
        return Err(PinlockError::NoRepinQueued);
    }
    p.next = NextPin::None;
    save_pin(env, dep, &p);
    PinlockRepinCancelled { dep: dep.clone() }.publish(env);
    Ok(())
}

/// Stop trusting `dep`. Calls through Pinlock then refuse with `NotPinned`,
/// so this is safe to do without a delay. Leaves an `Unpinned` marker and
/// drops any queued re-pin (a queued retire is kept): trusting `dep` again
/// needs [`queue_repin`] and the full delay. `dep` stays in the pinned set,
/// so [`require_pinned`] refuses until it is re-pinned or retired.
/// Governance only.
pub fn unpin(env: &Env, dep: &Address) -> Result<(), PinlockError> {
    governed(env)?;
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?;
    if !p.is_active() {
        return Err(PinlockError::NotPinned);
    }
    p.status = PinStatus::Unpinned(env.ledger().timestamp());
    p.mode = PinMode::Enforce;
    if matches!(p.next, NextPin::Queued(_)) {
        p.next = NextPin::None;
    }
    save_pin(env, dep, &p);
    PinlockUnpinned { dep: dep.clone() }.publish(env);
    Ok(())
}

/// Queue removing `dep` from the pinned set, for a dependency your contract
/// no longer calls (e.g. after migrating to a new oracle). Until [`retire`]
/// runs, `dep` is checked exactly as before. Replaces any queued re-pin.
/// Governance only. Returns the eta.
pub fn queue_retire(env: &Env, dep: &Address) -> Result<u64, PinlockError> {
    let cfg = governed(env)?;
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?;
    if let PinStatus::Retired(_) = p.status {
        return Err(PinlockError::NotPinned);
    }
    let eta = env.ledger().timestamp().saturating_add(cfg.delay);
    p.next = NextPin::Retire(eta);
    save_pin(env, dep, &p);
    PinlockRetireQueued {
        dep: dep.clone(),
        eta,
    }
    .publish(env);
    Ok(eta)
}

/// Drop a queued retire. Governance only.
pub fn cancel_retire(env: &Env, dep: &Address) -> Result<(), PinlockError> {
    governed(env)?;
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?;
    if !matches!(p.next, NextPin::Retire(_)) {
        return Err(PinlockError::NoRetireQueued);
    }
    p.next = NextPin::None;
    save_pin(env, dep, &p);
    PinlockRetireCancelled { dep: dep.clone() }.publish(env);
    Ok(())
}

/// Carry out a queued retire once its delay has passed: `dep` leaves the
/// pinned set (its slot is free again) and gets a `Retired` marker, so
/// [`require_pinned`] stops checking it and [`check`] refuses it. An
/// immediate [`pin`] stays refused (`PreviouslyPinned`); trusting it again
/// needs [`queue_repin`] and the full delay. Governance only.
pub fn retire(env: &Env, dep: &Address) -> Result<(), PinlockError> {
    governed(env)?;
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?;
    let eta = match p.next {
        NextPin::Retire(eta) => eta,
        _ => return Err(PinlockError::NoRetireQueued),
    };
    if env.ledger().timestamp() < eta {
        return Err(PinlockError::RetirePending);
    }
    let mut set = load_set(env);
    if let Some(i) = set.first_index_of(dep.clone()) {
        set.remove(i);
        save_set(env, &set);
    }
    p.status = PinStatus::Retired(env.ledger().timestamp());
    p.next = NextPin::None;
    p.mode = PinMode::Enforce;
    save_pin(env, dep, &p);
    PinlockRetired { dep: dep.clone() }.publish(env);
    Ok(())
}

/// Queue switching `dep` to warn mode: from `now + delay` on, a mismatch
/// emits [`PinlockMismatch`] and lets the call through instead of refusing.
/// Until then it is enforced. Delayed because it turns protection off.
/// Governance only. Returns the eta (or the existing one if already queued
/// or already warning).
pub fn queue_warn(env: &Env, dep: &Address) -> Result<u64, PinlockError> {
    let cfg = governed(env)?;
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?;
    if !p.is_active() {
        return Err(PinlockError::NotPinned);
    }
    let now = env.ledger().timestamp();
    let eta = match p.mode {
        PinMode::Warn => return Ok(now),
        PinMode::EnforceUntil(eta) => return Ok(eta),
        PinMode::Enforce => now.saturating_add(cfg.delay),
    };
    p.mode = PinMode::EnforceUntil(eta);
    save_pin(env, dep, &p);
    PinlockWarnQueued { dep: dep.clone(), eta }.publish(env);
    Ok(eta)
}

/// Switch `dep` to enforce mode now (also drops a queued switch to warn).
/// Immediate because it only adds protection. Governance only.
pub fn set_enforce(env: &Env, dep: &Address) -> Result<(), PinlockError> {
    governed(env)?;
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?;
    p.mode = PinMode::Enforce;
    save_pin(env, dep, &p);
    PinlockModeSet { dep: dep.clone(), mode: PinMode::Enforce }.publish(env);
    Ok(())
}

// ---------------------------------------------------------------- Stellar Registry

/// `registry.fetch_hash(wasm_name, Some(version))`, read-only.
/// (stellar-registry/contracts v0.9.0, `registry/wasm.rs`: `Publishable::fetch_hash`.)
fn registry_hash(env: &Env, registry: &Address, wasm_name: &String, version: &String) -> Result<BytesN<32>, PinlockError> {
    let args: Vec<Val> = (wasm_name.clone(), Some(version.clone())).into_val(env);
    match env.try_invoke_contract::<BytesN<32>, soroban_sdk::Error>(registry, &Symbol::new(env, "fetch_hash"), args) {
        Ok(Ok(h)) => Ok(h),
        _ => Err(PinlockError::NotPublished),
    }
}

/// Whether `registry` is a *managed* registry: it has a manager, who must
/// approve the first publish of every name (v0.9.0, `lib.rs` `manager()` and
/// `registry/wasm.rs` `authorize`). The `unverified` registry has none.
fn registry_is_managed(env: &Env, registry: &Address) -> bool {
    matches!(
        env.try_invoke_contract::<Option<Address>, soroban_sdk::Error>(registry, &Symbol::new(env, "manager"), Vec::new(env)),
        Ok(Ok(Some(_)))
    )
}

/// Pin `dep` by name: read `registry.fetch_hash(wasm_name, version)` and pin
/// that hash, refusing ([`PinlockError::NotThatVersion`]) if `dep`'s live code
/// isn't that version. The registry contract itself is pinned too (a `Code`
/// pin), since name lookups trust its code; if it is already pinned it must
/// still match. Like [`pin`], only for a never-pinned `dep`. Governance only.
pub fn pin_named(env: &Env, dep: &Address, registry: &Address, wasm_name: String, version: String) -> Result<PinState, PinlockError> {
    governed(env)?;
    match load_pin(env, registry) {
        None => {
            pin_unchecked(env, registry, PinMode::Enforce)?;
        }
        Some(_) => check(env, registry)?,
    }
    let h = registry_hash(env, registry, &wasm_name, &version)?;
    if observe(env, dep)? != PinState::Code(h) {
        return Err(PinlockError::NotThatVersion);
    }
    let state = pin_unchecked(env, dep, PinMode::Enforce)?;
    let named = NamedPin { registry: registry.clone(), wasm_name, version };
    env.storage().persistent().set(&PinlockKey::PinlockNamed(dep.clone()), &named);
    PinlockNamedPinned { dep: dep.clone(), registry: named.registry, wasm_name: named.wasm_name, version: named.version }.publish(env);
    Ok(state)
}

/// Move a [`pin_named`] dependency to `new_version` of the same name.
/// Accepted **at once** only if the registry is managed (has a manager), it
/// still matches its own pin, and `dep`'s live code is exactly the registry's
/// hash for `new_version`. Otherwise (unverified registry, or `dep` not yet
/// upgraded) the published hash is queued through the normal delay, as
/// [`queue_repin`] does. A version that isn't published is refused
/// ([`PinlockError::NotPublished`]). Governance only. Returns true when
/// accepted at once.
pub fn repin_named(env: &Env, dep: &Address, new_version: String) -> Result<bool, PinlockError> {
    let cfg = governed(env)?;
    let key = PinlockKey::PinlockNamed(dep.clone());
    let mut named: NamedPin = env.storage().persistent().get(&key).ok_or(PinlockError::NotNamed)?;
    let mut p = load_pin(env, dep).ok_or(PinlockError::NotPinned)?;
    if !p.is_active() {
        return Err(PinlockError::NotPinned);
    }
    check(env, &named.registry)?;
    let h = registry_hash(env, &named.registry, &named.wasm_name, &new_version)?;
    let target = PinState::Code(h);
    let fast = registry_is_managed(env, &named.registry) && observe(env, dep)? == target;
    if fast {
        p.current = target.clone();
        p.next = NextPin::None;
        save_pin(env, dep, &p);
        PinlockRepinPromoted { dep: dep.clone(), state: target }.publish(env);
    } else {
        queue_unchecked(env, &cfg, dep, target)?;
    }
    named.version = new_version.clone();
    env.storage().persistent().set(&key, &named);
    env.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
    PinlockRepinNamed { dep: dep.clone(), version: new_version, fast }.publish(env);
    Ok(fast)
}

/// The registry reference of a [`pin_named`] dependency, if any.
pub fn get_named(env: &Env, dep: &Address) -> Option<NamedPin> {
    env.storage().persistent().get(&PinlockKey::PinlockNamed(dep.clone()))
}

/// What a guarded call does on a mismatch of `dep` right now: `Warn` or
/// `Enforce` (a queued switch counts as `Warn` once its eta has passed).
pub fn mode(env: &Env, dep: &Address) -> Option<PinMode> {
    let p = load_pin(env, dep)?;
    Some(if p.mode.warns_at(env.ledger().timestamp()) { PinMode::Warn } else { PinMode::Enforce })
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
    if !active && !matches!(p.next, NextPin::Queued(_)) {
        return Err(PinlockError::NotPinned); // R2: unpinned/retired, no re-pin queued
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

    let warn = p.mode.warns_at(env.ledger().timestamp());
    if let NextPin::Queued(q) = &p.next {
        if q.state == observed {
            if env.ledger().timestamp() < q.eta {
                if warn {
                    warned(env, dep, &p.current, observed);
                    return Ok(());
                }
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
    if warn {
        warned(env, dep, &p.current, observed); // R7 / R8 / R9, warn mode
        return Ok(());
    }
    Err(mismatch(&p.current, &observed)) // R7 / R8 / R9
}

/// Warn mode: report the mismatch and let the call through.
fn warned(env: &Env, dep: &Address, expected: &PinState, observed: PinState) {
    PinlockMismatch {
        dep: dep.clone(),
        expected: expected.clone(),
        observed,
    }
    .publish(env);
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
