#![no_std]
//! Owns a CAP-0085 executable reference ("fleet" code pointer).
//! No auth on purpose: test fixture only, never deploy to mainnet.
use soroban_sdk::{contract, contractimpl, Address, BytesN, ContractExecutable, ContractExecutableRef, Env, String};

#[contract]
pub struct Manager;

#[contractimpl]
impl Manager {
    /// Point the tag at a Wasm hash. Every fleet member follows it.
    pub fn publish(env: Env, tag: String, wasm_hash: BytesN<32>) {
        env.executable_refs().set(&tag, &wasm_hash);
    }
    pub fn current(env: Env, tag: String) -> Option<BytesN<32>> {
        env.executable_refs().get(&tag)
    }
    /// Deploy a fleet member whose code is the reference, not a fixed hash.
    pub fn deploy(env: Env, tag: String, salt: BytesN<32>) -> Address {
        env.deployer().with_current_contract(salt).deploy_contract(
            ContractExecutable::ExternalRef(ContractExecutableRef {
                owner: env.current_contract_address(),
                tag,
            }),
            (),
        )
    }
}
