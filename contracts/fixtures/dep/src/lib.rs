#![no_std]
//! Test dependency. Built twice: default = v1, `--features v2` = v2.
//! `upgrade` has NO auth on purpose: test fixture only, never deploy to mainnet.
use soroban_sdk::{contract, contractimpl, BytesN, Env};

#[contract]
pub struct Target;

#[contractimpl]
impl Target {
    pub fn version(_env: Env) -> u32 {
        if cfg!(feature = "v2") { 2 } else { 1 }
    }
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) {
        env.deployer().update_current_contract_wasm(new_wasm_hash);
    }
}
