#![no_std]
//! Reads another address's executable on-chain and refuses calls when a
//! pinned code hash has changed. Spike for the Ward idea.
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, symbol_short,
    Executable, Address, Env, IntoVal, Symbol, Val, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Error {
    NotPinned = 1,
    Missing = 2,
    CodeChanged = 3,
    AdminChanged = 4,
    AdminCodeChanged = 5,
}

#[contracttype]
pub enum Key {
    Pin(Address),
    TokenPin(Address),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct AdminPin {
    pub admin: Address,
    pub exec: Executable,
}

#[contract]
pub struct Probe;

#[contractimpl]
impl Probe {
    /// Raw lookup: Wasm(hash) | StellarAsset | Account, or None.
    pub fn exec(_env: Env, addr: Address) -> Option<Executable> {
        addr.executable()
    }

    /// Record the dependency's executable as it is right now.
    pub fn pin(env: Env, dep: Address) -> Executable {
        let ex = dep.executable().unwrap_or_else(|| panic_with_error!(&env, Error::Missing));
        env.storage().persistent().set(&Key::Pin(dep), &ex);
        ex
    }

    pub fn pinned(env: Env, dep: Address) -> Option<Executable> {
        env.storage().persistent().get(&Key::Pin(dep))
    }

    /// Check the pin, then call dep.version() in the same transaction.
    pub fn guarded(env: Env, dep: Address) -> u32 {
        let want: Executable = env
            .storage()
            .persistent()
            .get(&Key::Pin(dep.clone()))
            .unwrap_or_else(|| panic_with_error!(&env, Error::NotPinned));
        let now = dep.executable().unwrap_or_else(|| panic_with_error!(&env, Error::Missing));
        if now != want {
            panic_with_error!(&env, Error::CodeChanged);
        }
        let f: Symbol = symbol_short!("version");
        env.invoke_contract::<u32>(&dep, &f, Vec::<Val>::new(&env).into_val(&env))
    }

    fn read_admin(env: &Env, token: &Address) -> AdminPin {
        let admin: Address =
            env.invoke_contract(token, &Symbol::new(env, "admin"), Vec::<Val>::new(env));
        let exec = admin.executable().unwrap_or_else(|| panic_with_error!(env, Error::Missing));
        AdminPin { admin, exec }
    }

    /// Pin a SAC's admin address and the admin's executable.
    pub fn pin_token(env: Env, token: Address) -> AdminPin {
        let p = Self::read_admin(&env, &token);
        env.storage().persistent().set(&Key::TokenPin(token), &p);
        p
    }

    pub fn admin_now(env: Env, token: Address) -> AdminPin {
        Self::read_admin(&env, &token)
    }

    /// Check admin + admin code, then call token.decimals() in the same tx.
    pub fn guarded_token(env: Env, token: Address) -> u32 {
        let want: AdminPin = env
            .storage()
            .persistent()
            .get(&Key::TokenPin(token.clone()))
            .unwrap_or_else(|| panic_with_error!(&env, Error::NotPinned));
        let now = Self::read_admin(&env, &token);
        if now.admin != want.admin {
            panic_with_error!(&env, Error::AdminChanged);
        }
        if now.exec != want.exec {
            panic_with_error!(&env, Error::AdminCodeChanged);
        }
        env.invoke_contract::<u32>(&token, &Symbol::new(&env, "decimals"), Vec::<Val>::new(&env))
    }
}
