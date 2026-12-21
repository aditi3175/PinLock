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
mod relay {
    soroban_sdk::contractimport!(file = "../fixtures/wasm/relay.wasm");
}
mod setrelay {
    soroban_sdk::contractimport!(file = "../fixtures/wasm/setrelay.wasm");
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
fn retiring_an_unused_dependency_reopens_deposits_after_delay() {
    // Migration: governance pinned a dependency the vault no longer calls,
    // then unpinned it. require_pinned refuses until it is retired.
    let t = pinned();
    let old = t.env.register(oracle::WASM, ());
    t.v.pin(&old);
    t.v.unpin(&old);
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::NotPinned as u32);
    t.v.queue_retire(&old);
    t.env.ledger().with_mut(|l| l.timestamp += DELAY - 1);
    assert_eq!(t.v.try_retire(&old), Err(Ok(PinlockError::RetirePending)));
    t.env.ledger().with_mut(|l| l.timestamp += 1);
    t.v.retire(&old);
    assert_eq!(t.v.pinned().len(), 2);
    assert_eq!(t.v.deposit(&t.user, &100), 100);
}

#[test]
fn config_reports_governance_and_delay() {
    let t = setup();
    let c = t.v.config().unwrap();
    assert_eq!((c.governance, c.delay), (t.gov.clone(), DELAY));
}

#[test]
#[should_panic(expected = "Error(Contract, #7016)")]
fn constructor_refuses_a_delay_below_the_minimum() {
    let t = setup();
    t.env.register(VaultDemo, (t.gov.clone(), t.token.clone(), t.oracle.clone(), pinlock::MIN_DELAY - 1));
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

// ---------------------------------------------------------------- deep dependency (vault -> oracle -> source)

struct Deep {
    t: T,
    /// The vault's oracle: an immutable relay (B).
    relay: Address,
    /// What the relay reads its rate from: upgradeable (C).
    source: Address,
}

/// Vault whose oracle is an immutable relay over an upgradeable source.
/// Governance pins token + relay (pin_all) and the source (indirect pin).
fn deep() -> Deep {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = sac.address();
    let issuer = sac.issuer().address();
    StellarAssetClient::new(&env, &token).set_admin(&issuer);
    let source = env.register(oracle::WASM, ());
    let relay = env.register(relay::WASM, (source.clone(),));
    let gov = Address::generate(&env);
    let vault = env.register(VaultDemo, (gov.clone(), token.clone(), relay.clone(), DELAY));
    let v = VaultDemoClient::new(&env, &vault);
    let user = Address::generate(&env);
    StellarAssetClient::new(&env, &token).mint(&user, &1_000);
    v.pin_all();
    v.pin(&source);
    let t = T { env, v, vault, gov, user, token, issuer, oracle: relay.clone() };
    Deep { t, relay, source }
}

#[test]
fn deep_pinned_set_has_direct_and_indirect() {
    let d = deep();
    assert_eq!(
        d.t.v.pinned(),
        soroban_sdk::vec![&d.t.env, d.t.token.clone(), d.relay.clone(), d.source.clone()]
    );
    assert_eq!(d.t.v.deposit(&d.t.user, &100), 100);
}

#[test]
fn deep_source_upgrade_refuses_deposit_though_oracle_code_unchanged() {
    let d = deep();
    let t = &d.t;
    t.v.deposit(&d.t.user, &100);
    oracle::Client::new(&t.env, &d.source).upgrade(&upload(&t.env, ORACLE_V2));

    // The oracle (relay) itself still matches its pin...
    t.v.check(&d.relay);
    // ...but it now returns the upgraded source's rate,
    assert_eq!(relay::Client::new(&t.env, &d.relay).rate(), 105);
    // and the pinned source is what refuses.
    assert_eq!(t.v.try_check(&d.source), Err(Ok(PinlockError::CodeChanged)));
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::CodeChanged as u32);
    // No funds moved on the refused deposit; withdraw still works.
    assert_eq!(t.v.balance(&t.user), 100);
    assert_eq!(tbal(t, &t.user), 900);
    t.v.withdraw(&t.user, &100);
    assert_eq!(tbal(t, &t.user), 1_000);
}

#[test]
fn deep_without_indirect_pin_the_change_goes_through() {
    // Same chain, but governance pinned only the direct dependencies.
    let d = deep();
    let t = &d.t;
    // Rebuild without the source pin: fresh vault on the same chain.
    let vault2 = t.env.register(VaultDemo, (t.gov.clone(), t.token.clone(), d.relay.clone(), DELAY));
    let v2 = VaultDemoClient::new(&t.env, &vault2);
    v2.pin_all();
    oracle::Client::new(&t.env, &d.source).upgrade(&upload(&t.env, ORACLE_V2));
    assert_eq!(v2.deposit(&t.user, &100), 105); // the new rate is used, unnoticed
}

#[test]
fn deep_repin_source_after_delay_resumes_at_new_rate() {
    let d = deep();
    let t = &d.t;
    oracle::Client::new(&t.env, &d.source).upgrade(&upload(&t.env, ORACLE_V2));
    t.v.queue_observed(&d.source);
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::RepinPending as u32);
    t.env.ledger().with_mut(|l| l.timestamp += DELAY);
    assert_eq!(t.v.deposit(&t.user, &100), 105);
}

// ---------------------------------------------------------------- warn mode

#[test]
fn warn_mode_oracle_upgrade_lets_deposit_through_and_reports_it() {
    use soroban_sdk::testutils::Events as _;
    use soroban_sdk::xdr::{ContractEventBody, ScSymbol, ScVal};
    let t = setup();
    t.v.pin(&t.token);
    t.v.pin_warn(&t.oracle);
    t.v.deposit(&t.user, &100);
    oracle::Client::new(&t.env, &t.oracle).upgrade(&upload(&t.env, ORACLE_V2));
    t.v.deposit(&t.user, &100); // accepted in warn mode
    let topic = ScVal::Symbol(ScSymbol("pinlock_mismatch".try_into().unwrap()));
    let n = t
        .env
        .events()
        .all()
        .events()
        .iter()
        .filter(|e| { let ContractEventBody::V0(b) = &e.body; b.topics.first() == Some(&topic) })
        .count();
    assert_eq!(n, 1, "one PinlockMismatch for the changed oracle");
    assert_eq!(t.v.balance(&t.user), 200);
    // The token is still enforced: changing its admin refuses deposits.
    let other = t.env.register(sacadmin::WASM, ());
    StellarAssetClient::new(&t.env, &t.token).set_admin(&other);
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::AdminChanged as u32);
}

#[test]
fn switching_the_vault_oracle_to_warn_waits_for_the_delay() {
    let t = pinned();
    t.v.queue_warn(&t.oracle);
    oracle::Client::new(&t.env, &t.oracle).upgrade(&upload(&t.env, ORACLE_V2));
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::CodeChanged as u32);
    t.env.ledger().with_mut(|l| l.timestamp += DELAY);
    t.v.deposit(&t.user, &100);
    t.v.set_enforce(&t.oracle);
    assert_eq!(code(t.v.try_deposit(&t.user, &100)), PinlockError::CodeChanged as u32);
}

// ---------------------------------------------------------------- re-point (a middle contract with a setter)

/// Limit, stated in the docs: a middle contract with a setter can re-point to
/// a different child without any code change. Every pin still matches, so
/// require_pinned lets the call through; only an off-chain check (Pinlock
/// Scan's baseline) sees the new stored address.
#[test]
fn re_point_through_a_setter_is_not_seen_by_on_chain_pins() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = sac.address();
    StellarAssetClient::new(&env, &token).set_admin(&sac.issuer().address());
    let source = env.register(oracle::WASM, ());
    // A second source, upgraded to v2 (rate 105), never pinned.
    let other = env.register(oracle::WASM, ());
    oracle::Client::new(&env, &other).upgrade(&upload(&env, ORACLE_V2));
    let admin = Address::generate(&env);
    let relay = env.register(setrelay::WASM, (admin.clone(), source.clone()));
    let gov = Address::generate(&env);
    let vault = env.register(VaultDemo, (gov.clone(), token.clone(), relay.clone(), DELAY));
    let v = VaultDemoClient::new(&env, &vault);
    let user = Address::generate(&env);
    StellarAssetClient::new(&env, &token).mint(&user, &1_000);
    v.pin_all();
    v.pin(&source);
    let r = setrelay::Client::new(&env, &relay);
    assert_eq!(r.rate(), 100);
    let relay_code = relay.executable();

    r.set_source(&other);

    assert_eq!(relay.executable(), relay_code, "the relay's code did not change");
    assert_eq!(r.rate(), 105, "but it now reads the other source");
    v.check(&relay);
    v.check(&source);
    // Every pin matches, so the deposit goes through, priced with the other
    // source's rate (105 instead of 100).
    assert_eq!(v.deposit(&user, &100), 105);
}
