//! Pinlock fork: opt-in oracle pin. Not part of upstream Blend.
//!
//! A pool that calls `pinlock_init` and `pinlock_pin_oracle` refuses new risk
//! while its oracle's code differs from the pinned code, until governance
//! re-pins it after the delay: new borrows (flash loans included) and
//! collateral withdrawals by a user with debt (`Pool::guard_new_risk`).
//! Everything else that reads a price (health checks, liquidations, bad-debt
//! and interest auctions, supply, repay, withdrawals without debt) is never
//! halted: it emits `PinlockMismatch` and goes on. For a lending protocol,
//! halting liquidations on an oracle change could leave bad debt, so only new
//! risk is guarded. The cost: until governance re-pins, liquidations run at the
//! changed oracle's prices, so a bad oracle can still liquidate healthy
//! positions; Pinlock here stops new borrowing against those prices, not
//! liquidations. `pinlock_init` without `pinlock_pin_oracle` refuses every
//! borrow (#7003 NotPinned) until the oracle is pinned: call them together.
//! In warn mode nothing is refused. A pool that never opts in
//! behaves as upstream. Pinlock governance is the pool admin at init time.
use soroban_sdk::{contractclient, contractimpl, panic_with_error, Env};

// A child of `contract` so the generated client code can reach PoolContractClient's fields.
use super::{PoolContract, PoolContractArgs, PoolContractClient};
use crate::storage;

#[contractclient(name = "PoolPinlockClient")]
pub trait PoolPinlock {
    /// (Admin only) Opt in: Pinlock with the current admin as governance and
    /// a re-pin delay of `delay` seconds (at least 3,600). Once only.
    fn pinlock_init(e: Env, delay: u64);

    /// (Governance) Pin the pool's oracle at its current code. `warn`: a
    /// changed oracle is reported (`PinlockMismatch`) instead of refused.
    fn pinlock_pin_oracle(e: Env, warn: bool) -> pinlock::PinState;

    /// (Governance) Switch the oracle pin to enforce, at once.
    fn pinlock_set_enforce(e: Env);

    /// (Governance) Switch the oracle pin to warn, after the delay. Returns the eta.
    fn pinlock_queue_warn(e: Env) -> u64;

    /// (Governance) Accept the oracle's current code after the delay.
    fn pinlock_queue_observed(e: Env) -> pinlock::Queued;

    /// The oracle's pin, if any.
    fn pinlock_oracle_pin(e: Env) -> Option<pinlock::Pin>;
}

#[contractimpl]
impl PoolPinlock for PoolContract {
    fn pinlock_init(e: Env, delay: u64) {
        let admin = storage::get_admin(&e);
        admin.require_auth();
        pinlock::init(&e, admin, delay).unwrap_or_else(|err| panic_with_error!(&e, err));
    }

    fn pinlock_pin_oracle(e: Env, warn: bool) -> pinlock::PinState {
        let oracle = storage::get_pool_config(&e).oracle;
        let r = if warn { pinlock::pin_warn(&e, &oracle) } else { pinlock::pin(&e, &oracle) };
        r.unwrap_or_else(|err| panic_with_error!(&e, err))
    }

    fn pinlock_set_enforce(e: Env) {
        let oracle = storage::get_pool_config(&e).oracle;
        pinlock::set_enforce(&e, &oracle).unwrap_or_else(|err| panic_with_error!(&e, err));
    }

    fn pinlock_queue_warn(e: Env) -> u64 {
        let oracle = storage::get_pool_config(&e).oracle;
        pinlock::queue_warn(&e, &oracle).unwrap_or_else(|err| panic_with_error!(&e, err))
    }

    fn pinlock_queue_observed(e: Env) -> pinlock::Queued {
        let oracle = storage::get_pool_config(&e).oracle;
        pinlock::queue_observed(&e, &oracle).unwrap_or_else(|err| panic_with_error!(&e, err))
    }

    fn pinlock_oracle_pin(e: Env) -> Option<pinlock::Pin> {
        pinlock::get_pin(&e, &storage::get_pool_config(&e).oracle)
    }
}
