#![no_std]
//! Test/demo dependency standing in for an oracle. Built twice:
//! default = v1 (rate 100), `--features v2` = v2 (rate 105).
//! `upgrade` has NO auth on purpose: test fixture only, never deploy to mainnet.
use soroban_sdk::{contract, contractimpl, BytesN, Env};

#[contract]
pub struct Dep;

#[contractimpl]
impl Dep {
    pub fn version(_env: Env) -> u32 {
        if cfg!(feature = "v2") { 2 } else { 1 }
    }
    /// Price/rate in basis of 100. v2 changes it, as an oracle upgrade might.
    pub fn rate(_env: Env) -> i128 {
        if cfg!(feature = "v2") { 105 } else { 100 }
    }
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) {
        env.deployer().update_current_contract_wasm(new_wasm_hash);
    }
}
