#![no_std]
//! # vault-demo
//!
//! A minimal vault that shows how a protocol embeds Pinlock. It has two
//! dependencies it does not control:
//!
//! - `token`: a Stellar Asset Contract. Pinlock pins its admin address and
//!   that admin's code.
//! - `oracle`: a Wasm contract that supplies a rate. Pinlock pins its code hash.
//!
//! `deposit` calls `pinlock::require_pinned` before touching either: it checks
//! every dependency governance has pinned. That is the token and the oracle,
//! plus any **indirect** dependency governance pins with `pin(dep)`, such as
//! the contract the oracle reads its rate from (A -> B -> C). If any of them
//! changed since it was pinned, the deposit is refused in the same
//! transaction and no funds move, even when the oracle's own code didn't change.
//!
//! `withdraw` is deliberately **not** guarded: when a dependency changes,
//! users must still be able to leave. It only uses the token's `transfer`.
//!
//! This is demo code: one asset, no shares, no fees. Do not use as a vault.

use pinlock::{PinState, PinlockError, Queued};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env,
    String, Symbol, Val, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum VaultError {
    ZeroAmount = 1,
    InsufficientBalance = 2,
    BadRate = 3,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Token,
    Oracle,
    Balance(Address),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deposited {
    #[topic]
    pub from: Address,
    pub amount: i128,
    pub value: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Withdrawn {
    #[topic]
    pub to: Address,
    pub amount: i128,
}

#[contract]
pub struct VaultDemo;

fn token_addr(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Token).unwrap()
}

fn oracle_addr(env: &Env) -> Address {
    env.storage().instance().get(&DataKey::Oracle).unwrap()
}

fn balance_of(env: &Env, who: &Address) -> i128 {
    env.storage()
        .persistent()
        .get(&DataKey::Balance(who.clone()))
        .unwrap_or(0)
}

fn set_balance(env: &Env, who: &Address, v: i128) {
    let key = DataKey::Balance(who.clone());
    if v == 0 {
        env.storage().persistent().remove(&key);
    } else {
        env.storage().persistent().set(&key, &v);
    }
}

#[contractimpl]
impl VaultDemo {
    /// `governance` controls pins; `delay` (seconds) is the re-pin notice period.
    pub fn __constructor(
        env: Env,
        governance: Address,
        token: Address,
        oracle: Address,
        delay: u64,
    ) -> Result<(), PinlockError> {
        pinlock::init(&env, governance, delay)?;
        env.storage().instance().set(&DataKey::Token, &token);
        env.storage().instance().set(&DataKey::Oracle, &oracle);
        Ok(())
    }

    // ------------------------------------------------ user functions

    /// Deposit `amount` of the token. Guarded by Pinlock on every pinned
    /// dependency. Returns the deposit's value at the oracle rate.
    pub fn deposit(env: Env, from: Address, amount: i128) -> Result<i128, VaultError> {
        from.require_auth();
        if amount <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        let tok = token_addr(&env);
        let orc = oracle_addr(&env);

        // The line that matters: refuse if any pinned dependency changed
        // (token, oracle, and anything the oracle depends on that was pinned).
        pinlock::require_pinned(&env);

        let rate: i128 =
            env.invoke_contract(&orc, &Symbol::new(&env, "rate"), Vec::<Val>::new(&env));
        if rate <= 0 {
            return Err(VaultError::BadRate);
        }
        token::Client::new(&env, &tok).transfer(&from, &env.current_contract_address(), &amount);
        set_balance(&env, &from, balance_of(&env, &from) + amount);

        let value = amount * rate / 100;
        Deposited {
            from,
            amount,
            value,
        }
        .publish(&env);
        Ok(value)
    }

    /// Withdraw. Not guarded, so users can always exit.
    pub fn withdraw(env: Env, to: Address, amount: i128) -> Result<(), VaultError> {
        to.require_auth();
        if amount <= 0 {
            return Err(VaultError::ZeroAmount);
        }
        let bal = balance_of(&env, &to);
        if amount > bal {
            return Err(VaultError::InsufficientBalance);
        }
        set_balance(&env, &to, bal - amount);
        token::Client::new(&env, &token_addr(&env)).transfer(
            &env.current_contract_address(),
            &to,
            &amount,
        );
        Withdrawn { to, amount }.publish(&env);
        Ok(())
    }

    pub fn balance(env: Env, user: Address) -> i128 {
        balance_of(&env, &user)
    }

    pub fn token(env: Env) -> Address {
        token_addr(&env)
    }

    pub fn oracle(env: Env) -> Address {
        oracle_addr(&env)
    }

    // ------------------------------------------------ governance (Pinlock)

    /// Pin both dependencies from their live state. Governance only.
    pub fn pin_all(env: Env) -> Result<(), PinlockError> {
        pinlock::pin(&env, &token_addr(&env))?;
        pinlock::pin(&env, &oracle_addr(&env))?;
        Ok(())
    }

    pub fn pin(env: Env, dep: Address) -> Result<PinState, PinlockError> {
        pinlock::pin(&env, &dep)
    }

    pub fn queue_repin(env: Env, dep: Address, expected: PinState) -> Result<u64, PinlockError> {
        pinlock::queue_repin(&env, &dep, expected)
    }

    pub fn queue_observed(env: Env, dep: Address) -> Result<Queued, PinlockError> {
        pinlock::queue_observed(&env, &dep)
    }

    pub fn cancel_repin(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::cancel_repin(&env, &dep)
    }

    pub fn unpin(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::unpin(&env, &dep)
    }

    /// Stop checking a dependency the vault no longer calls (after the delay).
    pub fn queue_retire(env: Env, dep: Address) -> Result<u64, PinlockError> {
        pinlock::queue_retire(&env, &dep)
    }

    pub fn cancel_retire(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::cancel_retire(&env, &dep)
    }

    pub fn retire(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::retire(&env, &dep)
    }

    /// Pin a never-pinned dependency in warn mode: a change of it is reported
    /// (`PinlockMismatch` event) instead of refusing deposits.
    pub fn pin_warn(env: Env, dep: Address) -> Result<PinState, PinlockError> {
        pinlock::pin_warn(&env, &dep)
    }

    /// Queue switching an enforced dependency to warn mode (after the delay).
    pub fn queue_warn(env: Env, dep: Address) -> Result<u64, PinlockError> {
        pinlock::queue_warn(&env, &dep)
    }

    /// Switch a dependency to enforce mode now.
    pub fn set_enforce(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::set_enforce(&env, &dep)
    }

    /// Pin `dep` to `version` of `wasm_name` in a Stellar Registry contract
    /// (and pin the registry). Refuses if `dep` isn't running that version.
    pub fn pin_named(env: Env, dep: Address, registry: Address, wasm_name: String, version: String) -> Result<PinState, PinlockError> {
        pinlock::pin_named(&env, &dep, &registry, wasm_name, version)
    }

    /// Move a named pin to `new_version`: at once in a managed registry when
    /// `dep` already runs it, otherwise queued with the delay.
    pub fn repin_named(env: Env, dep: Address, new_version: String) -> Result<bool, PinlockError> {
        pinlock::repin_named(&env, &dep, new_version)
    }

    /// The registry reference of a named pin.
    pub fn get_named(env: Env, dep: Address) -> Option<pinlock::NamedPin> {
        pinlock::get_named(&env, &dep)
    }

    /// Enforce or Warn: what a deposit does if `dep` changed.
    pub fn mode(env: Env, dep: Address) -> Option<pinlock::PinMode> {
        pinlock::mode(&env, &dep)
    }

    /// Governance address and re-pin / retire delay, for UIs and monitors.
    pub fn config(env: Env) -> Option<pinlock::Config> {
        pinlock::config(&env)
    }

    /// Every dependency pinned so far (direct and indirect), in pin order.
    pub fn pinned(env: Env) -> Vec<Address> {
        pinlock::pinned(&env)
    }

    pub fn get_pin(env: Env, dep: Address) -> Option<pinlock::Pin> {
        pinlock::get_pin(&env, &dep)
    }

    /// Check one dependency without depositing, for UIs and monitors:
    /// Ok, or the error a deposit would hit now. If a queued re-pin has
    /// matured and matches, this promotes it (a storage write).
    pub fn check(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::check(&env, &dep)
    }
}

#[cfg(test)]
mod test;
