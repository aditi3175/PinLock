#![no_std]
//! Test/demo "B" in A -> B -> C: an oracle front-end that reads its rate from
//! a source contract. **Immutable**: no upgrade function, so B's code hash
//! never changes. The source address lives in instance storage, where
//! Pinlock Scan finds it. Test fixture only, never deploy to mainnet.
use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, Symbol, Val, Vec};

#[contracttype]
enum Key {
    Source,
}

#[contract]
pub struct Relay;

#[contractimpl]
impl Relay {
    pub fn __constructor(env: Env, source: Address) {
        env.storage().instance().set(&Key::Source, &source);
    }
    pub fn source(env: Env) -> Address {
        env.storage().instance().get(&Key::Source).unwrap()
    }
    /// The source's rate, passed through unchanged.
    pub fn rate(env: Env) -> i128 {
        let src = Self::source(env.clone());
        env.invoke_contract(&src, &Symbol::new(&env, "rate"), Vec::<Val>::new(&env))
    }
}
