//! One test per accept/refusal rule (R1–R9) and per governance path.
//! Fixture contracts are real Wasm (built by scripts/build-fixtures.sh),
//! so `Address::executable()` and upgrades behave as on-chain.
#![cfg(test)]
extern crate std;

use crate::{self as pinlock, PinState, PinlockError};
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Ledger as _},
    token::StellarAssetClient,
    Address, BytesN, Env, Executable, String, Symbol, Val, Vec,
};

mod dep {
    soroban_sdk::contractimport!(file = "../fixtures/wasm/dep_v1.wasm");
}
mod sacadmin {
    soroban_sdk::contractimport!(file = "../fixtures/wasm/sacadmin_v1.wasm");
}
mod manager {
    soroban_sdk::contractimport!(file = "../fixtures/wasm/manager.wasm");
}
const DEP_V2: &[u8] = include_bytes!("../../fixtures/wasm/dep_v2.wasm");
const SACADMIN_V2: &[u8] = include_bytes!("../../fixtures/wasm/sacadmin_v2.wasm");

/// Minimal integrator: exposes Pinlock's API plus two guarded calls.
#[contract]
pub struct Harness;

#[contractimpl]
impl Harness {
    pub fn init(env: Env, governance: Address, delay: u64) -> Result<(), PinlockError> {
        pinlock::init(&env, governance, delay)
    }
    pub fn pin(env: Env, dep: Address) -> Result<PinState, PinlockError> {
        pinlock::pin(&env, &dep)
    }
    pub fn queue_repin(env: Env, dep: Address, expected: PinState) -> Result<u64, PinlockError> {
        pinlock::queue_repin(&env, &dep, expected)
    }
    pub fn queue_observed(env: Env, dep: Address) -> Result<pinlock::Queued, PinlockError> {
        pinlock::queue_observed(&env, &dep)
    }
    pub fn cancel_repin(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::cancel_repin(&env, &dep)
    }
    pub fn unpin(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::unpin(&env, &dep)
    }
    pub fn check(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::check(&env, &dep)
    }
    pub fn get_pin(env: Env, dep: Address) -> Option<pinlock::Pin> {
        pinlock::get_pin(&env, &dep)
    }
    /// require() then dep.version(): what an integrator actually does.
    pub fn guarded_version(env: Env, dep: Address) -> u32 {
        pinlock::require(&env, &dep);
        env.invoke_contract(&dep, &Symbol::new(&env, "version"), Vec::<Val>::new(&env))
    }
    /// require() then token.decimals().
    pub fn guarded_decimals(env: Env, token: Address) -> u32 {
        pinlock::require(&env, &token);
        env.invoke_contract(&token, &Symbol::new(&env, "decimals"), Vec::<Val>::new(&env))
    }
}

const DELAY: u64 = 3_600;

struct T {
    env: Env,
    h: HarnessClient<'static>,
    gov: Address,
}

fn setup() -> T {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = 1_000_000);
    let id = env.register(Harness, ());
    let h = HarnessClient::new(&env, &id);
    let gov = Address::generate(&env);
    h.init(&gov, &DELAY);
    T { env, h, gov }
}

fn setup_uninit() -> (Env, HarnessClient<'static>) {
    let env = Env::default();
    env.mock_all_auths();
    let id = env.register(Harness, ());
    let h = HarnessClient::new(&env, &id);
    (env, h)
}

fn deploy_dep(env: &Env) -> Address {
    env.register(dep::WASM, ())
}

fn upload(env: &Env, wasm: &[u8]) -> BytesN<32> {
    env.deployer().upload_contract_wasm(wasm)
}

fn wasm_hash(addr: &Address) -> BytesN<32> {
    match addr.executable() {
        Some(Executable::Wasm(h)) => h,
        other => panic!("not wasm: {other:?}"),
    }
}

fn warp(env: &Env, secs: u64) {
    env.ledger().with_mut(|l| l.timestamp += secs);
}

fn err<R: core::fmt::Debug, E1: core::fmt::Debug, E2: core::fmt::Debug>(
    r: Result<Result<R, E1>, Result<PinlockError, E2>>,
) -> PinlockError {
    match r {
        Err(Ok(e)) => e,
        other => panic!("expected PinlockError, got {other:?}"),
    }
}

/// SAC whose admin is its issuer: a real account on the test ledger, as
/// for classic assets on mainnet. Returns (sac, issuer_account).
fn deploy_sac(env: &Env) -> (Address, Address) {
    let tmp = Address::generate(env);
    let sac = env.register_stellar_asset_contract_v2(tmp);
    let issuer = sac.issuer().address();
    StellarAssetClient::new(env, &sac.address()).set_admin(&issuer);
    (sac.address(), issuer)
}

// ---------------------------------------------------------------- init / R1

#[test]
fn init_twice_refused() {
    let t = setup();
    assert_eq!(err(t.h.try_init(&t.gov, &DELAY)), PinlockError::AlreadyInitialized);
}

#[test]
fn r1_check_before_init_refused() {
    let (env, h) = setup_uninit();
    let d = deploy_dep(&env);
    assert_eq!(err(h.try_check(&d)), PinlockError::NotInitialized);
}

#[test]
fn r1_pin_before_init_refused() {
    let (env, h) = setup_uninit();
    let d = deploy_dep(&env);
    assert_eq!(err(h.try_pin(&d)), PinlockError::NotInitialized);
}

// ---------------------------------------------------------------- pinning

#[test]
fn pin_requires_governance_auth() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.env.set_auths(&[]); // drop mock_all_auths
    assert!(t.h.try_pin(&d).is_err());
    assert!(t.h.get_pin(&d).is_none());
}

#[test]
fn pin_records_governance_as_authorizer() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let auths = t.env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, t.gov);
}

#[test]
fn pin_twice_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    assert_eq!(err(t.h.try_pin(&d)), PinlockError::AlreadyPinned);
}

#[test]
fn pin_account_refused() {
    let t = setup();
    // The SAC issuer is a real account entry on the test ledger.
    let (_, issuer) = deploy_sac(&t.env);
    assert_eq!(err(t.h.try_pin(&issuer)), PinlockError::NotAContract);
}

#[test]
fn pin_missing_contract_refused() {
    let t = setup();
    let ghost = Address::generate(&t.env); // contract-type address, nothing deployed
    assert_eq!(err(t.h.try_pin(&ghost)), PinlockError::Missing);
}

#[test]
fn pin_wasm_stores_code_hash() {
    let t = setup();
    let d = deploy_dep(&t.env);
    assert_eq!(t.h.pin(&d), PinState::Code(wasm_hash(&d)));
}

#[test]
fn pin_sac_stores_admin_and_admin_exec() {
    let t = setup();
    let (sac, issuer) = deploy_sac(&t.env);
    assert_eq!(t.h.pin(&sac), PinState::Sac(issuer, Executable::Account));
}

// ---------------------------------------------------------------- R2 / R4

#[test]
fn r2_unpinned_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::NotPinned);
}

#[test]
fn r4_unchanged_wasm_accepted_and_call_goes_through() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.h.check(&d);
    assert_eq!(t.h.guarded_version(&d), 1);
}

#[test]
fn r4_unchanged_sac_accepted_and_call_goes_through() {
    let t = setup();
    let (sac, _) = deploy_sac(&t.env);
    t.h.pin(&sac);
    assert_eq!(t.h.guarded_decimals(&sac), 7);
}

// ---------------------------------------------------------------- R7 code

#[test]
fn r7_upgraded_wasm_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    assert_eq!(dep::Client::new(&t.env, &d).version(), 2); // really upgraded
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged);
}

#[test]
fn r7_guarded_call_panics_with_code_changed() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    let r = t.h.try_guarded_version(&d);
    assert_eq!(
        r.err().unwrap().unwrap(),
        soroban_sdk::Error::from_contract_error(PinlockError::CodeChanged as u32)
    );
}

#[test]
fn r7_fleet_repoint_refused() {
    // CAP-0085: member's code changes when the owner re-points the tag,
    // with no transaction on the member itself.
    let t = setup();
    let m = t.env.register(manager::WASM, ());
    let mc = manager::Client::new(&t.env, &m);
    let v1 = upload(&t.env, dep::WASM);
    let v2 = upload(&t.env, DEP_V2);
    let tag = String::from_str(&t.env, "fleet");
    mc.publish(&tag, &v1);
    let member = mc.deploy(&tag, &BytesN::from_array(&t.env, &[1; 32]));
    assert_eq!(t.h.pin(&member), PinState::Code(v1));
    assert_eq!(t.h.guarded_version(&member), 1);
    mc.publish(&tag, &v2);
    assert_eq!(err(t.h.try_check(&member)), PinlockError::CodeChanged);
}

// ---------------------------------------------------------------- R8 / R9 SAC admin

#[test]
fn r8_sac_admin_moved_to_new_address_refused() {
    let t = setup();
    let (sac, _) = deploy_sac(&t.env);
    t.h.pin(&sac);
    let a = t.env.register(sacadmin::WASM, ());
    StellarAssetClient::new(&t.env, &sac).set_admin(&a);
    assert_eq!(err(t.h.try_check(&sac)), PinlockError::AdminChanged);
}

#[test]
fn r8_sac_admin_handed_to_contract_with_same_code_refused() {
    // B runs exactly A's code: a hash-only pin would pass this.
    let t = setup();
    let (sac, _) = deploy_sac(&t.env);
    let a = t.env.register(sacadmin::WASM, ());
    let b = t.env.register(sacadmin::WASM, ());
    assert_eq!(wasm_hash(&a), wasm_hash(&b));
    StellarAssetClient::new(&t.env, &sac).set_admin(&a);
    t.h.pin(&sac);
    sacadmin::Client::new(&t.env, &a).hand_over(&sac, &b);
    assert_eq!(err(t.h.try_check(&sac)), PinlockError::AdminChanged);
}

#[test]
fn r9_sac_admin_contract_upgraded_refused() {
    let t = setup();
    let (sac, _) = deploy_sac(&t.env);
    let a = t.env.register(sacadmin::WASM, ());
    StellarAssetClient::new(&t.env, &sac).set_admin(&a);
    t.h.pin(&sac);
    let v2 = upload(&t.env, SACADMIN_V2);
    sacadmin::Client::new(&t.env, &a).upgrade(&v2);
    assert_eq!(err(t.h.try_check(&sac)), PinlockError::AdminCodeChanged);
}

#[test]
fn r9_guarded_token_call_panics_with_admin_code_changed() {
    let t = setup();
    let (sac, _) = deploy_sac(&t.env);
    let a = t.env.register(sacadmin::WASM, ());
    StellarAssetClient::new(&t.env, &sac).set_admin(&a);
    t.h.pin(&sac);
    let v2 = upload(&t.env, SACADMIN_V2);
    sacadmin::Client::new(&t.env, &a).upgrade(&v2);
    let r = t.h.try_guarded_decimals(&sac);
    assert_eq!(
        r.err().unwrap().unwrap(),
        soroban_sdk::Error::from_contract_error(PinlockError::AdminCodeChanged as u32)
    );
}

// ---------------------------------------------------------------- R5 / R6 re-pin

#[test]
fn r5_proactive_repin_upgrade_after_delay_never_stops() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    let eta = t.h.queue_repin(&d, &PinState::Code(v2.clone()));
    assert_eq!(eta, 1_000_000 + DELAY);
    warp(&t.env, DELAY);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    assert_eq!(t.h.guarded_version(&d), 2);
    // promoted: v2 is now current, queue cleared
    let p = t.h.get_pin(&d).unwrap();
    assert_eq!(p.current, PinState::Code(v2));
    assert!(p.next.is_none());
}

#[test]
fn r5_old_code_not_accepted_after_promotion() {
    let t = setup();
    let d = deploy_dep(&t.env);
    let v1 = wasm_hash(&d);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    t.h.queue_repin(&d, &PinState::Code(v2.clone()));
    warp(&t.env, DELAY);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    t.h.check(&d);
    // roll back to v1: no longer pinned
    dep::Client::new(&t.env, &d).upgrade(&v1);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged);
}

#[test]
fn r6_queued_but_delay_not_passed_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    t.h.queue_repin(&d, &PinState::Code(v2.clone()));
    dep::Client::new(&t.env, &d).upgrade(&v2);
    warp(&t.env, DELAY - 1);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::RepinPending);
    warp(&t.env, 1);
    t.h.check(&d);
}

#[test]
fn r7_queued_state_differs_from_observed_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    let other = upload(&t.env, sacadmin::WASM); // some other uploaded code
    t.h.queue_repin(&d, &PinState::Code(other));
    warp(&t.env, DELAY);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged);
}

#[test]
fn reactive_queue_observed_reopens_after_delay() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    dep::Client::new(&t.env, &d).upgrade(&v2); // unannounced upgrade
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged);
    let q = t.h.queue_observed(&d);
    assert_eq!(q.state, PinState::Code(v2));
    assert_eq!(err(t.h.try_check(&d)), PinlockError::RepinPending);
    warp(&t.env, DELAY);
    assert_eq!(t.h.guarded_version(&d), 2);
}

#[test]
fn r5_proactive_sac_admin_handover() {
    let t = setup();
    let (sac, _) = deploy_sac(&t.env);
    let a = t.env.register(sacadmin::WASM, ());
    let b = t.env.register(sacadmin::WASM, ());
    StellarAssetClient::new(&t.env, &sac).set_admin(&a);
    t.h.pin(&sac);
    let b_exec = b.executable().unwrap();
    t.h.queue_repin(&sac, &PinState::Sac(b.clone(), b_exec));
    warp(&t.env, DELAY);
    sacadmin::Client::new(&t.env, &a).hand_over(&sac, &b);
    assert_eq!(t.h.guarded_decimals(&sac), 7);
}

#[test]
fn queue_repin_requires_governance_auth() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    t.env.set_auths(&[]);
    assert!(t.h.try_queue_repin(&d, &PinState::Code(v2)).is_err());
    assert!(t.h.get_pin(&d).unwrap().next.is_none());
}

#[test]
fn queue_repin_on_unpinned_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    let v2 = upload(&t.env, DEP_V2);
    assert_eq!(
        err(t.h.try_queue_repin(&d, &PinState::Code(v2))),
        PinlockError::NotPinned
    );
}

#[test]
fn cancel_repin_keeps_refusing_after_delay() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    t.h.queue_repin(&d, &PinState::Code(v2.clone()));
    t.h.cancel_repin(&d);
    warp(&t.env, DELAY);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged);
}

#[test]
fn cancel_with_nothing_queued_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    assert_eq!(err(t.h.try_cancel_repin(&d)), PinlockError::NoRepinQueued);
}

#[test]
fn cancel_requires_governance_auth() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    t.h.queue_repin(&d, &PinState::Code(v2));
    t.env.set_auths(&[]);
    assert!(t.h.try_cancel_repin(&d).is_err());
    assert!(t.h.get_pin(&d).unwrap().next.is_some());
}

// ---------------------------------------------------------------- unpin

#[test]
fn unpin_then_calls_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.h.unpin(&d);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::NotPinned);
    let p = t.h.get_pin(&d).unwrap();
    assert_eq!(p.status, pinlock::PinStatus::Unpinned(1_000_000));
}

#[test]
fn unpin_then_pin_respects_delay() {
    // A compromised governance key must not be able to unpin + pin to skip
    // the delay: an unpinned dependency can only come back via the queue.
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.h.unpin(&d);
    assert_eq!(err(t.h.try_pin(&d)), PinlockError::PreviouslyPinned);

    // Swap in new code while unpinned, then try to trust it again.
    let v2 = upload(&t.env, DEP_V2);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    t.h.queue_observed(&d);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::RepinPending);
    warp(&t.env, DELAY - 1);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::RepinPending);
    warp(&t.env, 1);
    assert_eq!(t.h.guarded_version(&d), 2);
    let p = t.h.get_pin(&d).unwrap();
    assert!(p.is_active());
    assert_eq!(p.current, PinState::Code(v2));
}

#[test]
fn unpinned_old_code_not_accepted_without_queue() {
    // Even unchanged code is refused after unpin until a re-pin matures.
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.h.unpin(&d);
    warp(&t.env, DELAY * 10);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::NotPinned);
}

#[test]
fn unpinned_with_mismatched_queue_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.h.unpin(&d);
    let other = upload(&t.env, sacadmin::WASM);
    t.h.queue_repin(&d, &PinState::Code(other));
    warp(&t.env, DELAY);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::NotPinned);
}

#[test]
fn unpin_drops_queued_repin() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    t.h.queue_repin(&d, &PinState::Code(v2.clone()));
    t.h.unpin(&d);
    assert!(t.h.get_pin(&d).unwrap().next.is_none());
    warp(&t.env, DELAY);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::NotPinned);
}

#[test]
fn unpin_twice_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.h.unpin(&d);
    assert_eq!(err(t.h.try_unpin(&d)), PinlockError::NotPinned);
}

#[test]
fn unpin_unpinned_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    assert_eq!(err(t.h.try_unpin(&d)), PinlockError::NotPinned);
}

#[test]
fn unpin_requires_governance_auth() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.env.set_auths(&[]);
    assert!(t.h.try_unpin(&d).is_err());
    assert!(t.h.get_pin(&d).is_some());
}

// ---------------------------------------------------------------- isolation

#[test]
fn pins_are_per_dependency() {
    let t = setup();
    let d1 = deploy_dep(&t.env);
    let d2 = deploy_dep(&t.env);
    t.h.pin(&d1);
    t.h.pin(&d2);
    let v2 = upload(&t.env, DEP_V2);
    dep::Client::new(&t.env, &d1).upgrade(&v2);
    assert_eq!(err(t.h.try_check(&d1)), PinlockError::CodeChanged);
    assert_eq!(t.h.guarded_version(&d2), 1);
}

#[test]
fn check_does_not_need_governance_auth() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.env.set_auths(&[]);
    t.h.check(&d);
    assert_eq!(t.h.guarded_version(&d), 1);
}
