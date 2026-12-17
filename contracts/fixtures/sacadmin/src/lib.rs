#![no_std]
//! Contract that acts as a SAC admin. v1/v2 via feature.
//! No auth on purpose: test fixture only, never deploy to mainnet.
use soroban_sdk::{contract, contractimpl, symbol_short, Address, BytesN, Env, IntoVal};

#[contract]
pub struct SacAdmin;

#[contractimpl]
impl SacAdmin {
    pub fn version(_env: Env) -> u32 {
        if cfg!(feature = "v2") { 2 } else { 1 }
    }
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) {
        env.deployer().update_current_contract_wasm(new_wasm_hash);
    }
    /// Hand SAC admin to someone else. This contract is the direct caller,
    /// so its require_auth on the SAC is satisfied automatically.
    pub fn hand_over(env: Env, sac: Address, new_admin: Address) {
        env.invoke_contract::<()>(&sac, &symbol_short!("set_admin"), (new_admin,).into_val(&env));
    }
}
