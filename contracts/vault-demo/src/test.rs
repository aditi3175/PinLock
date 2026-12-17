//! vault-demo tests: deposits flow when pins match, are refused (and move
//! no funds) when a dependency changes, and withdrawals always work.
#![cfg(test)]
extern crate std;

use crate::{VaultDemo, VaultDemoClient, VaultError};
use pinlock::{PinState, PinlockError};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, InvokeError,
};

mod oracle {
    soroban_sdk::contractimport!(file = "../fixtures/wasm/dep_v1.wasm");
}
mod sacadmin {
    soroban_sdk::contractimport!(file = "../fixtures/wasm/sacadmin_v1.wasm");
}
const ORACLE_V2: &[u8] = include_bytes!("../../fixtures/wasm/dep_v2.wasm");
const SACADMIN_V2: &[u8] = include_bytes!("../../fixtures/wasm/sacadmin_v2.wasm");

const DELAY: u64 = 3_600;

struct T {
    env: Env,
    v: VaultDemoClient<'static>,
    vault: Address,
    gov: Address,
    user: Address,
    token: Address,
    issuer: Address,
    oracle: Address,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);

    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = sac.address();
    let issuer = sac.issuer().address();
    StellarAssetClient::new(&env, &token).set_admin(&issuer);

    let oracle = env.register(oracle::WASM, ());
    let gov = Address::generate(&env);
    let vault = env.register(VaultDemo, (gov.clone(), token.clone(), oracle.clone(), DELAY));
    let v = VaultDemoClient::new(&env, &vault);

    let user = Address::generate(&env);
    StellarAssetClient::new(&env, &token).mint(&user, &1_000);

    T { env, v, vault, gov, user, token, issuer, oracle }
}

fn pinned() -> T {
    let t = setup();
    t.v.pin_all();
    t
}

fn tbal(t: &T, who: &Address) -> i128 {
    TokenClient::new(&t.env, &t.token).balance(who)
}

fn upload(env: &Env, wasm: &[u8]) -> BytesN<32> {
    env.deployer().upload_contract_wasm(wasm)
}

/// Contract error code from a failed `try_` call, whichever error type raised it.
fn code<R: core::fmt::Debug, E1: core::fmt::Debug>(
    r: Result<Result<R, E1>, Result<VaultError, InvokeError>>,
) -> u32 {
    match r {
        Err(Ok(e)) => e as u32,
        Err(Err(InvokeError::Contract(c))) => c,
        other => panic!("expected contract error, got {other:?}"),
    }
}

// ---------------------------------------------------------------- happy path

#[test]
fn deposit_works_when_pins_match() {
    let t = pinned();
    assert_eq!(t.v.deposit(&t.user, &100), 100); // rate 100 => value 100
    assert_eq!(t.v.balance(&t.user), 100);
    assert_eq!(tbal(&t, &t.user), 900);
    assert_eq!(tbal(&t, &t.vault), 100);
}

#[test]
fn deposit_requires_user_auth() {
    let t = pinned();
    t.env.set_auths(&[]);
    assert!(t.v.try_deposit(&t.user, &100).is_err());
    assert_eq!(tbal(&t, &t.user), 1_000);
}

#[test]
fn zero_amount_refused() {
    let t = pinned();
    assert_eq!(code(t.v.try_deposit(&t.user, &0)), VaultError::ZeroAmount as u32);
}

// ---------------------------------------------------------------- Pinlock refusals

#[test]
fn deposit_before_pinning_refused() {
    let t = setup();
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::NotPinned as u32);
    assert_eq!(tbal(&t, &t.user), 1_000);
}

#[test]
fn oracle_upgrade_refuses_deposit_and_moves_no_funds() {
    let t = pinned();
    t.v.deposit(&t.user, &100);
    let v2 = upload(&t.env, ORACLE_V2);
    oracle::Client::new(&t.env, &t.oracle).upgrade(&v2);
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::CodeChanged as u32);
    assert_eq!(t.v.balance(&t.user), 100);
    assert_eq!(tbal(&t, &t.user), 900);
}

#[test]
fn token_admin_swap_refuses_deposit() {
    let t = pinned();
    let other = t.env.register(sacadmin::WASM, ());
    StellarAssetClient::new(&t.env, &t.token).set_admin(&other);
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::AdminChanged as u32);
    assert_eq!(tbal(&t, &t.user), 1_000);
}

#[test]
fn token_admin_code_upgrade_refuses_deposit() {
    let t = setup();
    let a = t.env.register(sacadmin::WASM, ());
    StellarAssetClient::new(&t.env, &t.token).set_admin(&a);
    t.v.pin_all();
    t.v.deposit(&t.user, &100);
    let v2 = upload(&t.env, SACADMIN_V2);
    sacadmin::Client::new(&t.env, &a).upgrade(&v2);
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::AdminCodeChanged as u32);
}

// ---------------------------------------------------------------- exits stay open

#[test]
fn withdraw_still_works_after_dependency_changed() {
    let t = pinned();
    t.v.deposit(&t.user, &300);
    let v2 = upload(&t.env, ORACLE_V2);
    oracle::Client::new(&t.env, &t.oracle).upgrade(&v2);
    let other = t.env.register(sacadmin::WASM, ());
    StellarAssetClient::new(&t.env, &t.token).set_admin(&other);
    t.v.withdraw(&t.user, &300);
    assert_eq!(t.v.balance(&t.user), 0);
    assert_eq!(tbal(&t, &t.user), 1_000);
}

#[test]
fn withdraw_more_than_balance_refused() {
    let t = pinned();
    t.v.deposit(&t.user, &100);
    assert_eq!(
        code(t.v.try_withdraw(&t.user, &101)),
        VaultError::InsufficientBalance as u32
    );
}

#[test]
fn withdraw_requires_user_auth() {
    let t = pinned();
    t.v.deposit(&t.user, &100);
    t.env.set_auths(&[]);
    assert!(t.v.try_withdraw(&t.user, &100).is_err());
    assert_eq!(t.v.balance(&t.user), 100);
}

// ---------------------------------------------------------------- governance

#[test]
fn pin_all_requires_governance_auth() {
    let t = setup();
    t.env.set_auths(&[]);
    assert!(t.v.try_pin_all().is_err());
    assert!(t.v.get_pin(&t.oracle).is_none());
}

#[test]
fn pin_all_records_expected_state() {
    let t = pinned();
    assert_eq!(
        t.v.get_pin(&t.token).unwrap().current,
        PinState::Sac(t.issuer.clone(), soroban_sdk::Executable::Account)
    );
    match t.v.get_pin(&t.oracle).unwrap().current {
        PinState::Code(_) => {}
        other => panic!("expected Code pin, got {other:?}"),
    }
}

#[test]
fn reactive_repin_reopens_deposits_after_delay_with_new_rate() {
    let t = pinned();
    let v2 = upload(&t.env, ORACLE_V2);
    oracle::Client::new(&t.env, &t.oracle).upgrade(&v2);
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::CodeChanged as u32);
    t.v.queue_observed(&t.oracle);
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::RepinPending as u32);
    t.env.ledger().with_mut(|l| l.timestamp += DELAY);
    assert_eq!(t.v.deposit(&t.user, &100), 105); // v2 rate
    let _ = &t.gov;
}

#[test]
fn proactive_repin_means_no_downtime() {
    let t = pinned();
    let v2 = upload(&t.env, ORACLE_V2);
    t.v.queue_repin(&t.oracle, &PinState::Code(v2.clone()));
    t.env.ledger().with_mut(|l| l.timestamp += DELAY);
    oracle::Client::new(&t.env, &t.oracle).upgrade(&v2);
    assert_eq!(t.v.deposit(&t.user, &100), 105);
}

#[test]
fn constructor_sets_dependencies() {
    let t = setup();
    assert_eq!(t.v.token(), t.token);
    assert_eq!(t.v.oracle(), t.oracle);
}
