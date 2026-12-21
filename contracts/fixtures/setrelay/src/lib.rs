#![no_std]
//! Test/demo "B" in A -> B -> C, like `relay`, but with an admin-only
//! `set_source`: it can re-point to a different source without any change to
//! its own code. On-chain pins can't see that; Pinlock Scan's baseline check
//! can. No upgrade function. Test fixture only, never deploy to mainnet.
use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, Symbol, Val, Vec};

#[contracttype]
enum Key {
    Admin,
    Source,
}

#[contract]
pub struct SetRelay;

#[contractimpl]
impl SetRelay {
    pub fn __constructor(env: Env, admin: Address, source: Address) {
        env.storage().instance().set(&Key::Admin, &admin);
        env.storage().instance().set(&Key::Source, &source);
    }
    pub fn source(env: Env) -> Address {
        env.storage().instance().get(&Key::Source).unwrap()
    }
    /// Re-point to another source. Admin only.
    pub fn set_source(env: Env, source: Address) {
        let admin: Address = env.storage().instance().get(&Key::Admin).unwrap();
        admin.require_auth();
        env.storage().instance().set(&Key::Source, &source);
    }
    /// The source's rate, passed through unchanged.
    pub fn rate(env: Env) -> i128 {
        let src = Self::source(env.clone());
        env.invoke_contract(&src, &Symbol::new(&env, "rate"), Vec::<Val>::new(&env))
    }
}

