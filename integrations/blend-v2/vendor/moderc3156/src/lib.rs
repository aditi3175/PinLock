#![no_std]
//! Interface shim. Blend's pool calls one function on a flash-loan receiver:
//! `exec_op(caller, token, amount, fee)`. Upstream gets this client from
//! xycloo/xycloans (`moderc3156`, soroban-sdk 22, no license file), which
//! can't be built with soroban-sdk 30, so the interface is declared here.

use soroban_sdk::{contractclient, Address, Env};

#[contractclient(name = "FlashLoanClient")]
pub trait FlashLoanReceiver {
    fn exec_op(env: Env, caller: Address, token: Address, amount: i128, fee: i128);
}
