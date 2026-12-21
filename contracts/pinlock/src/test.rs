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
mod relay {
    soroban_sdk::contractimport!(file = "../fixtures/wasm/relay.wasm");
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
    pub fn queue_retire(env: Env, dep: Address) -> Result<u64, PinlockError> {
        pinlock::queue_retire(&env, &dep)
    }
    pub fn cancel_retire(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::cancel_retire(&env, &dep)
    }
    pub fn retire(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::retire(&env, &dep)
    }
    pub fn check(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::check(&env, &dep)
    }
    pub fn pin_warn(env: Env, dep: Address) -> Result<PinState, PinlockError> {
        pinlock::pin_warn(&env, &dep)
    }
    pub fn queue_warn(env: Env, dep: Address) -> Result<u64, PinlockError> {
        pinlock::queue_warn(&env, &dep)
    }
    pub fn set_enforce(env: Env, dep: Address) -> Result<(), PinlockError> {
        pinlock::set_enforce(&env, &dep)
    }
    pub fn mode(env: Env, dep: Address) -> Option<pinlock::PinMode> {
        pinlock::mode(&env, &dep)
    }
    pub fn pin_named(env: Env, dep: Address, registry: Address, wasm_name: String, version: String) -> Result<PinState, PinlockError> {
        pinlock::pin_named(&env, &dep, &registry, wasm_name, version)
    }
    pub fn repin_named(env: Env, dep: Address, new_version: String) -> Result<bool, PinlockError> {
        pinlock::repin_named(&env, &dep, new_version)
    }
    pub fn get_named(env: Env, dep: Address) -> Option<pinlock::NamedPin> {
        pinlock::get_named(&env, &dep)
    }
    pub fn get_pin(env: Env, dep: Address) -> Option<pinlock::Pin> {
        pinlock::get_pin(&env, &dep)
    }
    /// require() then dep.version(): what an integrator actually does.
    pub fn guarded_version(env: Env, dep: Address) -> u32 {
        pinlock::require(&env, &dep);
        env.invoke_contract(&dep, &Symbol::new(&env, "version"), Vec::<Val>::new(&env))
    }
    pub fn pinned(env: Env) -> Vec<Address> {
        pinlock::pinned(&env)
    }
    pub fn check_all(env: Env, deps: Vec<Address>) -> Result<(), PinlockError> {
        pinlock::check_all(&env, &deps)
    }
    pub fn check_pinned(env: Env) -> Result<(), PinlockError> {
        pinlock::check_pinned(&env)
    }
    /// require_pinned() then relay.rate(): the deep-dependency integrator.
    pub fn guarded_rate(env: Env, relay: Address) -> i128 {
        pinlock::require_pinned(&env);
        env.invoke_contract(&relay, &Symbol::new(&env, "rate"), Vec::<Val>::new(&env))
    }
    /// require_all([relay, source]) then relay.rate().
    pub fn guarded_rate_all(env: Env, relay: Address, source: Address) -> i128 {
        pinlock::require_all(&env, &soroban_sdk::vec![&env, relay.clone(), source]);
        env.invoke_contract(&relay, &Symbol::new(&env, "rate"), Vec::<Val>::new(&env))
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
fn r8_sac_admin_moved_to_an_account_not_on_the_ledger_refused_as_missing() {
    // Seen on testnet (proofs `check`): set_admin to a fresh, unfunded G...
    // account. Here: a generated address with nothing on the ledger. The
    // admin no longer resolves, so check refuses with Missing before
    // comparing admins.
    let t = setup();
    let (sac, _) = deploy_sac(&t.env);
    t.h.pin(&sac);
    let a = Address::generate(&t.env);
    StellarAssetClient::new(&t.env, &sac).set_admin(&a);
    assert_eq!(err(t.h.try_check(&sac)), PinlockError::Missing);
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

// ---------------------------------------------------------------- deep dependencies (A -> B -> C)

/// B = immutable relay reading its rate from C = upgradeable dep. Returns (relay, source).
fn deploy_chain(env: &Env) -> (Address, Address) {
    let source = deploy_dep(env);
    let relay = env.register(relay::WASM, (source.clone(),));
    (relay, source)
}

#[test]
fn pinned_set_lists_pins_in_order() {
    let t = setup();
    let (b, c) = deploy_chain(&t.env);
    assert_eq!(t.h.pinned().len(), 0);
    t.h.pin(&b);
    t.h.pin(&c);
    assert_eq!(t.h.pinned(), soroban_sdk::vec![&t.env, b, c]);
}

#[test]
fn require_pinned_with_nothing_pinned_refused() {
    let t = setup();
    assert_eq!(err(t.h.try_check_pinned()), PinlockError::NotPinned);
}

#[test]
fn require_pinned_before_init_refused() {
    let (_env, h) = setup_uninit();
    assert_eq!(err(h.try_check_pinned()), PinlockError::NotInitialized);
}

#[test]
fn deep_dependency_unchanged_call_goes_through() {
    let t = setup();
    let (b, c) = deploy_chain(&t.env);
    t.h.pin(&b);
    t.h.pin(&c);
    assert_eq!(t.h.guarded_rate(&b), 100);
    assert_eq!(t.h.guarded_rate_all(&b, &c), 100);
}

#[test]
fn deep_dependency_upgrade_refused_though_middle_code_unchanged() {
    let t = setup();
    let (b, c) = deploy_chain(&t.env);
    t.h.pin(&b);
    t.h.pin(&c);
    let b_hash = wasm_hash(&b);
    dep::Client::new(&t.env, &c).upgrade(&upload(&t.env, DEP_V2));
    // B's own code did not change, and B alone still passes...
    assert_eq!(wasm_hash(&b), b_hash);
    t.h.check(&b);
    // ...but what B returns did (100 -> 105), and the pinned source refuses.
    assert_eq!(relay::Client::new(&t.env, &b).rate(), 105);
    assert_eq!(err(t.h.try_check(&c)), PinlockError::CodeChanged);
    assert_eq!(err(t.h.try_check_pinned()), PinlockError::CodeChanged);
    assert_eq!(
        err(t.h.try_check_all(&soroban_sdk::vec![&t.env, b.clone(), c.clone()])),
        PinlockError::CodeChanged
    );
    assert!(t.h.try_guarded_rate(&b).is_err());
    assert!(t.h.try_guarded_rate_all(&b, &c).is_err());
}

#[test]
fn deep_dependency_only_middle_pinned_misses_the_change() {
    // Documents why indirect pins matter: pinning B alone does not see C change.
    let t = setup();
    let (b, c) = deploy_chain(&t.env);
    t.h.pin(&b);
    dep::Client::new(&t.env, &c).upgrade(&upload(&t.env, DEP_V2));
    assert_eq!(t.h.guarded_rate(&b), 105);
}

#[test]
fn deep_dependency_repin_after_delay_resumes() {
    let t = setup();
    let (b, c) = deploy_chain(&t.env);
    t.h.pin(&b);
    t.h.pin(&c);
    dep::Client::new(&t.env, &c).upgrade(&upload(&t.env, DEP_V2));
    t.h.queue_observed(&c);
    assert_eq!(err(t.h.try_check_pinned()), PinlockError::RepinPending);
    warp(&t.env, DELAY);
    assert_eq!(t.h.guarded_rate(&b), 105);
}

#[test]
fn unpinned_dependency_stays_in_set_and_refuses() {
    // An unpin means "refuse", not "stop checking": otherwise governance could
    // unpin C instantly and let it change with no delay.
    let t = setup();
    let (b, c) = deploy_chain(&t.env);
    t.h.pin(&b);
    t.h.pin(&c);
    t.h.unpin(&c);
    assert_eq!(t.h.pinned().len(), 2);
    assert_eq!(err(t.h.try_check_pinned()), PinlockError::NotPinned);
    // Re-trusting it goes through the delayed path, as for a single pin.
    let state = pinlock::PinState::Code(wasm_hash(&c));
    t.h.queue_repin(&c, &state);
    assert_eq!(err(t.h.try_check_pinned()), PinlockError::RepinPending);
    warp(&t.env, DELAY);
    assert_eq!(t.h.guarded_rate(&b), 100);
    assert_eq!(t.h.pinned().len(), 2);
}

#[test]
fn pin_cap_enforced_and_unpinned_still_count() {
    let t = setup();
    let mut deps = std::vec::Vec::new();
    for _ in 0..pinlock::MAX_PINS {
        let d = deploy_dep(&t.env);
        t.h.pin(&d);
        deps.push(d);
    }
    let extra = deploy_dep(&t.env);
    assert_eq!(err(t.h.try_pin(&extra)), PinlockError::TooManyPins);
    t.h.unpin(&deps[0]);
    assert_eq!(err(t.h.try_pin(&extra)), PinlockError::TooManyPins);
    assert_eq!(t.h.pinned().len(), pinlock::MAX_PINS);
}

#[test]
fn pin_cap_failure_leaves_no_partial_pin() {
    let t = setup();
    for _ in 0..pinlock::MAX_PINS {
        t.h.pin(&deploy_dep(&t.env));
    }
    let extra = deploy_dep(&t.env);
    let _ = t.h.try_pin(&extra);
    assert!(t.h.get_pin(&extra).is_none());
}

/// Host cost of check_pinned for 1, 4 and 16 pinned Wasm dependencies, so the
/// cap can be judged. The harness runs natively in tests, so these figures
/// count host work (storage reads, executable lookups) but not the guest's own
/// Wasm instructions; the testnet replay measures the real cost by simulation.
#[test]
fn require_pinned_cost_by_number_of_pins() {
    let mut rows = std::vec::Vec::new();
    for n in [1u32, 4, 16] {
        let t = setup();
        for _ in 0..n {
            t.h.pin(&deploy_dep(&t.env));
        }
        t.env.cost_estimate().budget().reset_default();
        t.h.check_pinned();
        let b = t.env.cost_estimate().budget();
        rows.push((n, b.cpu_instruction_cost(), b.memory_bytes_cost()));
    }
    for (n, cpu, mem) in &rows {
        std::println!("check_pinned with {n:>2} pins: cpu {cpu:>10} instr, mem {mem:>9} bytes");
    }
    // 16 pins must stay well inside the 100M-instruction transaction limit.
    assert!(rows[2].1 < 20_000_000, "16 pins cost {} cpu", rows[2].1);
    // The figures quoted in INTEGRATE.md / ARCHITECTURE.md / docs/CLAIMS.md
    // (about 141k, 392k and 1.59M): fail if they drift by more than 10%.
    for ((n, cpu, _), claimed) in rows.iter().zip([141_000u64, 392_000, 1_590_000]) {
        let lo = claimed * 9 / 10;
        let hi = claimed * 11 / 10;
        assert!((lo..=hi).contains(cpu), "{n} pins: {cpu} cpu, docs say about {claimed}");
    }
}
#[test]
fn require_pinned_keeps_the_pinned_set_alive() {
    use soroban_sdk::testutils::storage::Persistent as _;
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    // Let most of the set's TTL run out (pin wrote it with ~30 days).
    t.env.ledger().with_mut(|l| l.sequence_number += 25 * 17_280);
    t.h.check_pinned();
    let ttl = t.env.as_contract(&t.h.address, || {
        t.env.storage().persistent().get_ttl(&crate::PinlockKey::PinlockSet)
    });
    assert!(ttl >= 29 * 17_280, "set TTL not extended on read: {ttl}");
}

// ---------------------------------------------------------------- min delay

#[test]
fn init_with_delay_below_minimum_refused() {
    let (env, h) = setup_uninit();
    let gov = Address::generate(&env);
    assert_eq!(err(h.try_init(&gov, &0)), PinlockError::DelayTooShort);
    assert_eq!(err(h.try_init(&gov, &(pinlock::MIN_DELAY - 1))), PinlockError::DelayTooShort);
    h.init(&gov, &pinlock::MIN_DELAY);
    assert_eq!(pinlock_cfg_delay(&env, &h), pinlock::MIN_DELAY);
}

fn pinlock_cfg_delay(env: &Env, h: &HarnessClient<'static>) -> u64 {
    env.as_contract(&h.address, || crate::config(env).unwrap().delay)
}

// ---------------------------------------------------------------- retire

/// Migration: the vault moved from oracle `old` to a new one and no longer
/// calls `old`. Unpinning alone leaves require_pinned refusing forever.
#[test]
fn retire_after_delay_removes_from_set_and_require_pinned_passes() {
    let t = setup();
    let (b, c) = deploy_chain(&t.env);
    let old = deploy_dep(&t.env);
    t.h.pin(&b);
    t.h.pin(&c);
    t.h.pin(&old);
    t.h.unpin(&old);
    assert_eq!(err(t.h.try_check_pinned()), PinlockError::NotPinned);

    let eta = t.h.queue_retire(&old);
    assert_eq!(eta, 1_000_000 + DELAY);
    warp(&t.env, DELAY);
    t.h.retire(&old);

    assert_eq!(t.h.pinned(), soroban_sdk::vec![&t.env, b.clone(), c.clone()]);
    assert_eq!(t.h.guarded_rate(&b), 100);
    // Retired means not trusted: a direct check refuses it.
    assert_eq!(err(t.h.try_check(&old)), PinlockError::NotPinned);
    let p = t.h.get_pin(&old).unwrap();
    assert_eq!(p.status, pinlock::PinStatus::Retired(1_000_000 + DELAY));
    assert_eq!(p.next, pinlock::NextPin::None);
}

#[test]
fn retire_before_delay_refused_and_dep_still_checked_meanwhile() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.h.queue_retire(&d);
    assert_eq!(err(t.h.try_retire(&d)), PinlockError::RetirePending);
    warp(&t.env, DELAY - 1);
    assert_eq!(err(t.h.try_retire(&d)), PinlockError::RetirePending);
    // While the retire waits, the pin is enforced exactly as before.
    assert_eq!(t.h.guarded_version(&d), 1);
    dep::Client::new(&t.env, &d).upgrade(&upload(&t.env, DEP_V2));
    assert_eq!(err(t.h.try_check_pinned()), PinlockError::CodeChanged);
    assert_eq!(t.h.pinned().len(), 1);
    warp(&t.env, 1);
    t.h.retire(&d);
    assert_eq!(t.h.pinned().len(), 0);
}

#[test]
fn retired_slot_is_reusable() {
    let t = setup();
    let mut deps = std::vec::Vec::new();
    for _ in 0..pinlock::MAX_PINS {
        let d = deploy_dep(&t.env);
        t.h.pin(&d);
        deps.push(d);
    }
    let extra = deploy_dep(&t.env);
    assert_eq!(err(t.h.try_pin(&extra)), PinlockError::TooManyPins);
    t.h.queue_retire(&deps[0]);
    warp(&t.env, DELAY);
    t.h.retire(&deps[0]);
    assert_eq!(t.h.pinned().len(), pinlock::MAX_PINS - 1);
    t.h.pin(&extra);
    assert_eq!(t.h.pinned().len(), pinlock::MAX_PINS);
    assert_eq!(t.h.check_pinned(), ());
}

#[test]
fn retire_then_pin_cannot_skip_the_delay() {
    // Retire + pin must not become a way to accept new code instantly.
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.h.queue_retire(&d);
    warp(&t.env, DELAY);
    t.h.retire(&d);
    assert_eq!(err(t.h.try_pin(&d)), PinlockError::PreviouslyPinned);

    // Upgrade, then try to trust it again: only the delayed path works, and
    // the dependency is back in the pinned set (refused) from the queue on.
    let v2 = upload(&t.env, DEP_V2);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    t.h.queue_observed(&d);
    assert_eq!(t.h.pinned(), soroban_sdk::vec![&t.env, d.clone()]);
    assert_eq!(err(t.h.try_check_pinned()), PinlockError::RepinPending);
    warp(&t.env, DELAY - 1);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::RepinPending);
    warp(&t.env, 1);
    assert_eq!(t.h.guarded_version(&d), 2);
    assert!(t.h.get_pin(&d).unwrap().is_active());
}

#[test]
fn unpin_then_pin_still_cannot_skip_the_delay_with_retire_queued() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.h.queue_retire(&d);
    t.h.unpin(&d);
    // unpin keeps the queued retire; pin is still refused.
    assert_eq!(t.h.get_pin(&d).unwrap().next, pinlock::NextPin::Retire(1_000_000 + DELAY));
    assert_eq!(err(t.h.try_pin(&d)), PinlockError::PreviouslyPinned);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::NotPinned);
}

#[test]
fn reactivating_a_retired_dep_respects_the_cap() {
    let t = setup();
    let first = deploy_dep(&t.env);
    t.h.pin(&first);
    t.h.queue_retire(&first);
    warp(&t.env, DELAY);
    t.h.retire(&first);
    for _ in 0..pinlock::MAX_PINS {
        t.h.pin(&deploy_dep(&t.env));
    }
    let state = PinState::Code(wasm_hash(&first));
    assert_eq!(err(t.h.try_queue_repin(&first, &state)), PinlockError::TooManyPins);
    assert!(matches!(t.h.get_pin(&first).unwrap().status, pinlock::PinStatus::Retired(_)));
}

#[test]
fn retire_and_repin_replace_each_other_and_cancel() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    assert_eq!(err(t.h.try_retire(&d)), PinlockError::NoRetireQueued);
    assert_eq!(err(t.h.try_cancel_retire(&d)), PinlockError::NoRetireQueued);

    t.h.queue_retire(&d);
    assert_eq!(err(t.h.try_cancel_repin(&d)), PinlockError::NoRepinQueued);
    // A queued re-pin replaces the retire...
    t.h.queue_observed(&d);
    warp(&t.env, DELAY);
    assert_eq!(err(t.h.try_retire(&d)), PinlockError::NoRetireQueued);
    // ...and a queued retire replaces the re-pin, with a fresh delay.
    let eta = t.h.queue_retire(&d);
    assert_eq!(eta, 1_000_000 + 2 * DELAY);
    t.h.cancel_retire(&d);
    warp(&t.env, DELAY);
    assert_eq!(err(t.h.try_retire(&d)), PinlockError::NoRetireQueued);
    assert_eq!(t.h.pinned().len(), 1);
}

#[test]
fn retire_requires_governance_auth() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    t.env.set_auths(&[]);
    assert!(t.h.try_queue_retire(&d).is_err());
    t.env.mock_all_auths();
    t.h.queue_retire(&d);
    warp(&t.env, DELAY);
    t.env.set_auths(&[]);
    assert!(t.h.try_retire(&d).is_err());
    assert!(t.h.try_cancel_retire(&d).is_err());
    assert_eq!(t.h.pinned().len(), 1);
}

#[test]
fn queue_retire_on_never_pinned_or_retired_refused() {
    let t = setup();
    let d = deploy_dep(&t.env);
    assert_eq!(err(t.h.try_queue_retire(&d)), PinlockError::NotPinned);
    t.h.pin(&d);
    t.h.queue_retire(&d);
    warp(&t.env, DELAY);
    t.h.retire(&d);
    assert_eq!(err(t.h.try_queue_retire(&d)), PinlockError::NotPinned);
}

// ---------------------------------------------------------------- events

/// Every governance state change and every promotion emits one event, so
/// users and monitors can see a queued change during its delay.
#[test]
fn every_state_change_emits_an_event() {
    use soroban_sdk::testutils::Events as _;
    let t = setup();
    let d = deploy_dep(&t.env);
    let emitted = |what: &str| {
        let n = t.env.events().all().events().len();
        assert_eq!(n, 1, "{what}: expected 1 event, got {n}");
    };
    t.h.pin(&d);
    emitted("pin");
    t.h.queue_observed(&d);
    emitted("queue_repin");
    t.h.cancel_repin(&d);
    emitted("cancel_repin");
    dep::Client::new(&t.env, &d).upgrade(&upload(&t.env, DEP_V2));
    t.h.queue_observed(&d);
    emitted("queue_repin (reactive)");
    warp(&t.env, DELAY);
    t.h.check(&d);
    emitted("promotion");
    t.h.queue_retire(&d);
    emitted("queue_retire");
    t.h.cancel_retire(&d);
    emitted("cancel_retire");
    t.h.unpin(&d);
    emitted("unpin");
    t.h.queue_retire(&d);
    warp(&t.env, DELAY);
    t.h.retire(&d);
    emitted("retire");
}

// ---------------------------------------------------------------- warn mode

/// (expected, observed) of every PinlockMismatch the last call emitted.
fn mismatch_events(env: &Env) -> std::vec::Vec<(PinState, PinState)> {
    use soroban_sdk::testutils::Events as _;
    use soroban_sdk::xdr::{ContractEventBody, ScSymbol, ScVal};
    use soroban_sdk::TryFromVal;
    let sym = |s: &str| ScVal::Symbol(ScSymbol(s.try_into().unwrap()));
    let mut out = std::vec::Vec::new();
    for e in env.events().all().events() {
        let ContractEventBody::V0(b) = &e.body;
        if b.topics.first() != Some(&sym("pinlock_mismatch")) {
            continue;
        }
        let ScVal::Map(Some(m)) = &b.data else { panic!("event data is not a map") };
        let get = |k: &str| {
            let v = &m.iter().find(|x| x.key == sym(k)).expect(k).val;
            PinState::try_from_val(env, &Val::try_from_val(env, v).unwrap()).unwrap()
        };
        out.push((get("expected"), get("observed")));
    }
    out
}

fn upgraded_dep(t: &T) -> (Address, BytesN<32>, BytesN<32>) {
    let d = deploy_dep(&t.env);
    let v1 = wasm_hash(&d);
    (d, v1, upload(&t.env, DEP_V2))
}

#[test]
fn warn_changed_code_lets_the_call_through_and_emits_mismatch() {
    let t = setup();
    let (d, v1, v2) = upgraded_dep(&t);
    t.h.pin_warn(&d);
    assert_eq!(t.h.mode(&d), Some(pinlock::PinMode::Warn));
    t.h.check(&d);
    assert!(mismatch_events(&t.env).is_empty(), "no mismatch while unchanged");
    dep::Client::new(&t.env, &d).upgrade(&v2);
    assert_eq!(t.h.guarded_version(&d), 2); // the call went through
    assert_eq!(
        mismatch_events(&t.env),
        std::vec![(PinState::Code(v1.clone()), PinState::Code(v2.clone()))]
    );
    // The pin is not moved: warn reports every call until governance re-pins.
    assert_eq!(t.h.get_pin(&d).unwrap().current, PinState::Code(v1));
}

#[test]
fn warn_covers_sac_admin_changes() {
    let t = setup();
    let (sac, _) = deploy_sac(&t.env);
    t.h.pin_warn(&sac);
    let a = t.env.register(sacadmin::WASM, ());
    StellarAssetClient::new(&t.env, &sac).set_admin(&a);
    t.h.check(&sac);
    let ev = mismatch_events(&t.env);
    assert_eq!(ev.len(), 1);
    assert!(matches!(&ev[0].1, PinState::Sac(admin, _) if *admin == a));
}

#[test]
fn warn_still_refuses_a_missing_or_unpinned_dependency() {
    let t = setup();
    let other = deploy_dep(&t.env);
    assert_eq!(err(t.h.try_check(&other)), PinlockError::NotPinned);
    let (d, _, _) = upgraded_dep(&t);
    t.h.pin_warn(&d);
    t.h.unpin(&d);
    assert_eq!(t.h.mode(&d), Some(pinlock::PinMode::Enforce), "unpin resets to enforce");
    assert_eq!(err(t.h.try_check(&d)), PinlockError::NotPinned);
}

#[test]
fn enforce_is_the_default_mode() {
    let t = setup();
    let (d, _, v2) = upgraded_dep(&t);
    t.h.pin(&d);
    assert_eq!(t.h.mode(&d), Some(pinlock::PinMode::Enforce));
    dep::Client::new(&t.env, &d).upgrade(&v2);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged);
}

#[test]
fn warn_to_enforce_is_immediate() {
    let t = setup();
    let (d, _, v2) = upgraded_dep(&t);
    t.h.pin_warn(&d);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    t.h.check(&d); // warns
    t.h.set_enforce(&d); // same ledger, no delay
    assert_eq!(t.h.mode(&d), Some(pinlock::PinMode::Enforce));
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged);
}

#[test]
fn enforce_to_warn_cannot_skip_the_delay() {
    let t = setup();
    let (d, _, v2) = upgraded_dep(&t);
    t.h.pin(&d);
    let eta = t.h.queue_warn(&d);
    assert_eq!(eta, t.env.ledger().timestamp() + DELAY);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    // Still enforced during the delay, also just before the eta.
    assert_eq!(t.h.mode(&d), Some(pinlock::PinMode::Enforce));
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged);
    warp(&t.env, DELAY - 1);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged);
    // Queuing again doesn't restart or shorten it.
    assert_eq!(t.h.queue_warn(&d), eta);
    warp(&t.env, 1);
    assert_eq!(t.h.mode(&d), Some(pinlock::PinMode::Warn));
    t.h.check(&d);
    assert_eq!(mismatch_events(&t.env).len(), 1);
}

#[test]
fn enforce_to_warn_has_no_immediate_path() {
    // pin_warn is only for never-pinned dependencies, so it can't be used to
    // switch an enforced (or unpinned, or retired) pin to warn at once.
    let t = setup();
    let (d, _, _) = upgraded_dep(&t);
    t.h.pin(&d);
    assert_eq!(err(t.h.try_pin_warn(&d)), PinlockError::AlreadyPinned);
    t.h.unpin(&d);
    assert_eq!(err(t.h.try_pin_warn(&d)), PinlockError::PreviouslyPinned);
    let (e, _, _) = upgraded_dep(&t);
    t.h.pin(&e);
    t.h.queue_retire(&e);
    warp(&t.env, DELAY);
    t.h.retire(&e);
    assert_eq!(err(t.h.try_pin_warn(&e)), PinlockError::PreviouslyPinned);
}

#[test]
fn set_enforce_cancels_a_queued_switch_to_warn() {
    let t = setup();
    let (d, _, v2) = upgraded_dep(&t);
    t.h.pin(&d);
    t.h.queue_warn(&d);
    t.h.set_enforce(&d);
    warp(&t.env, DELAY);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged);
}

#[test]
fn warn_mode_survives_a_repin_and_promotes_normally() {
    let t = setup();
    let (d, _, v2) = upgraded_dep(&t);
    t.h.pin_warn(&d);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    t.h.queue_observed(&d);
    t.h.check(&d); // queued but not due: warn, not RepinPending
    assert_eq!(mismatch_events(&t.env).len(), 1);
    warp(&t.env, DELAY);
    t.h.check(&d); // promoted, no mismatch
    assert!(mismatch_events(&t.env).is_empty());
    assert_eq!(t.h.get_pin(&d).unwrap().current, PinState::Code(v2));
    assert_eq!(t.h.mode(&d), Some(pinlock::PinMode::Warn));
}

#[test]
fn retire_resets_warn_to_enforce() {
    let t = setup();
    let (d, _, _) = upgraded_dep(&t);
    t.h.pin_warn(&d);
    t.h.queue_retire(&d);
    warp(&t.env, DELAY);
    t.h.retire(&d);
    assert_eq!(t.h.get_pin(&d).unwrap().mode, pinlock::PinMode::Enforce);
}

#[test]
fn mode_changes_require_governance_auth() {
    let t = setup();
    let (d, _, _) = upgraded_dep(&t);
    let w = deploy_dep(&t.env);
    t.h.pin(&d);
    t.h.pin_warn(&w);
    t.env.set_auths(&[]);
    assert!(t.h.try_queue_warn(&d).is_err());
    assert!(t.h.try_set_enforce(&w).is_err());
    assert!(t.h.try_pin_warn(&deploy_dep(&t.env)).is_err());
    assert_eq!(t.h.mode(&d), Some(pinlock::PinMode::Enforce));
    assert_eq!(t.h.mode(&w), Some(pinlock::PinMode::Warn));
}

#[test]
fn queue_warn_on_unpinned_dependency_refused() {
    let t = setup();
    let (d, _, _) = upgraded_dep(&t);
    assert_eq!(err(t.h.try_queue_warn(&d)), PinlockError::NotPinned);
    t.h.pin(&d);
    t.h.unpin(&d);
    assert_eq!(err(t.h.try_queue_warn(&d)), PinlockError::NotPinned);
}

// ---------------------------------------------------------------- Stellar Registry
//
// The registry fixture is the exact Wasm the live testnet root registry runs
// (CAAXJETK…, code hash f9be3fac…cb75, stellar-registry/contracts v0.9.0,
// Apache-2.0); see contracts/fixtures/wasm/REGISTRY.md.

mod registry {
    soroban_sdk::contractimport!(file = "../fixtures/wasm/registry_v0_9_0.wasm");
}
const DEP_V1: &[u8] = include_bytes!("../../fixtures/wasm/dep_v1.wasm");
const RELAY: &[u8] = include_bytes!("../../fixtures/wasm/relay.wasm");

struct Reg {
    root: Address,       // managed: has a manager
    unverified: Address, // no manager: anyone may publish a new name
    author: Address,
}

fn registries(env: &Env) -> Reg {
    let admin = Address::generate(env);
    let manager = Address::generate(env);
    let root = env.register(registry::WASM, (admin, Some(manager), None::<Address>));
    let unverified = registry::Client::new(env, &root).fetch_contract_id(&s(env, "unverified"));
    Reg { root, unverified, author: Address::generate(env) }
}

fn s(env: &Env, v: &str) -> String {
    String::from_str(env, v)
}

fn publish(env: &Env, reg: &Address, author: &Address, name: &str, version: &str, wasm: &[u8]) {
    registry::Client::new(env, reg).publish(&s(env, name), author, &soroban_sdk::Bytes::from_slice(env, wasm), &s(env, version));
}

#[test]
fn registry_fixture_behaves_like_the_live_one() {
    let t = setup();
    let r = registries(&t.env);
    assert!(registry::Client::new(&t.env, &r.root).manager().is_some());
    assert!(registry::Client::new(&t.env, &r.unverified).manager().is_none());
    publish(&t.env, &r.root, &r.author, "oracle", "1.0.0", DEP_V1);
    let h = registry::Client::new(&t.env, &r.root).fetch_hash(&s(&t.env, "oracle"), &Some(s(&t.env, "1.0.0")));
    assert_eq!(h, wasm_hash(&deploy_dep(&t.env)));
}

#[test]
fn pin_named_pins_that_version_and_the_registry() {
    let t = setup();
    let r = registries(&t.env);
    publish(&t.env, &r.root, &r.author, "oracle", "1.0.0", DEP_V1);
    let d = deploy_dep(&t.env);
    let st = t.h.pin_named(&d, &r.root, &s(&t.env, "oracle"), &s(&t.env, "1.0.0"));
    assert_eq!(st, PinState::Code(wasm_hash(&d)));
    assert_eq!(t.h.get_named(&d).unwrap().version, s(&t.env, "1.0.0"));
    assert_eq!(t.h.pinned(), soroban_sdk::vec![&t.env, r.root.clone(), d.clone()]);
    t.h.check(&d);
    t.h.check(&r.root);
}

#[test]
fn pin_named_refuses_code_that_is_not_that_version() {
    let t = setup();
    let r = registries(&t.env);
    publish(&t.env, &r.root, &r.author, "oracle", "1.0.0", DEP_V2);
    let d = deploy_dep(&t.env); // runs v1, not the published 1.0.0
    assert_eq!(err(t.h.try_pin_named(&d, &r.root, &s(&t.env, "oracle"), &s(&t.env, "1.0.0"))), PinlockError::NotThatVersion);
    assert!(t.h.get_pin(&d).is_none());
}

#[test]
fn pin_named_refuses_an_unpublished_name_or_version() {
    let t = setup();
    let r = registries(&t.env);
    publish(&t.env, &r.root, &r.author, "oracle", "1.0.0", DEP_V1);
    let d = deploy_dep(&t.env);
    assert_eq!(err(t.h.try_pin_named(&d, &r.root, &s(&t.env, "oracle"), &s(&t.env, "9.9.9"))), PinlockError::NotPublished);
    assert_eq!(err(t.h.try_pin_named(&d, &r.root, &s(&t.env, "nope"), &s(&t.env, "1.0.0"))), PinlockError::NotPublished);
}

#[test]
fn repin_named_is_immediate_in_a_managed_registry_when_live_code_is_that_version() {
    let t = setup();
    let r = registries(&t.env);
    publish(&t.env, &r.root, &r.author, "oracle", "1.0.0", DEP_V1);
    let d = deploy_dep(&t.env);
    t.h.pin_named(&d, &r.root, &s(&t.env, "oracle"), &s(&t.env, "1.0.0"));
    publish(&t.env, &r.root, &r.author, "oracle", "1.1.0", DEP_V2);
    let v2 = registry::Client::new(&t.env, &r.root).fetch_hash(&s(&t.env, "oracle"), &Some(s(&t.env, "1.1.0")));
    dep::Client::new(&t.env, &d).upgrade(&v2);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged); // until re-pinned
    assert!(t.h.repin_named(&d, &s(&t.env, "1.1.0"))); // fast
    t.h.check(&d); // same ledger: no delay
    assert_eq!(t.h.get_pin(&d).unwrap().current, PinState::Code(v2));
    assert_eq!(t.h.get_named(&d).unwrap().version, s(&t.env, "1.1.0"));
}

#[test]
fn repin_named_in_the_unverified_registry_waits_for_the_delay() {
    let t = setup();
    let r = registries(&t.env);
    publish(&t.env, &r.unverified, &r.author, "oracle", "1.0.0", DEP_V1);
    let d = deploy_dep(&t.env);
    t.h.pin_named(&d, &r.unverified, &s(&t.env, "oracle"), &s(&t.env, "1.0.0"));
    publish(&t.env, &r.unverified, &r.author, "oracle", "1.1.0", DEP_V2);
    let v2 = registry::Client::new(&t.env, &r.unverified).fetch_hash(&s(&t.env, "oracle"), &Some(s(&t.env, "1.1.0")));
    dep::Client::new(&t.env, &d).upgrade(&v2);
    assert!(!t.h.repin_named(&d, &s(&t.env, "1.1.0"))); // not fast: no manager
    assert_eq!(err(t.h.try_check(&d)), PinlockError::RepinPending);
    warp(&t.env, DELAY);
    t.h.check(&d);
}

#[test]
fn repin_named_before_the_upgrade_queues_the_published_hash() {
    // Proactive: the new version is published, the dependency not yet upgraded.
    let t = setup();
    let r = registries(&t.env);
    publish(&t.env, &r.root, &r.author, "oracle", "1.0.0", DEP_V1);
    let d = deploy_dep(&t.env);
    t.h.pin_named(&d, &r.root, &s(&t.env, "oracle"), &s(&t.env, "1.0.0"));
    publish(&t.env, &r.root, &r.author, "oracle", "1.1.0", DEP_V2);
    assert!(!t.h.repin_named(&d, &s(&t.env, "1.1.0")));
    warp(&t.env, DELAY);
    let v2 = registry::Client::new(&t.env, &r.root).fetch_hash(&s(&t.env, "oracle"), &Some(s(&t.env, "1.1.0")));
    dep::Client::new(&t.env, &d).upgrade(&v2);
    t.h.check(&d); // promoted: no downtime
}

#[test]
fn repin_named_refuses_code_that_is_not_published() {
    let t = setup();
    let r = registries(&t.env);
    publish(&t.env, &r.root, &r.author, "oracle", "1.0.0", DEP_V1);
    let d = deploy_dep(&t.env);
    t.h.pin_named(&d, &r.root, &s(&t.env, "oracle"), &s(&t.env, "1.0.0"));
    publish(&t.env, &r.root, &r.author, "oracle", "1.1.0", DEP_V2);
    // The dependency moves to code that isn't any published version.
    dep::Client::new(&t.env, &d).upgrade(&upload(&t.env, RELAY));
    assert!(!t.h.repin_named(&d, &s(&t.env, "1.1.0"))); // no fast path
    warp(&t.env, DELAY);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged); // still refused
    assert_eq!(err(t.h.try_repin_named(&d, &s(&t.env, "2.0.0"))), PinlockError::NotPublished);
}

#[test]
fn repin_named_refused_when_the_registry_itself_changed() {
    let t = setup();
    let r = registries(&t.env);
    publish(&t.env, &r.root, &r.author, "oracle", "1.0.0", DEP_V1);
    let d = deploy_dep(&t.env);
    t.h.pin_named(&d, &r.root, &s(&t.env, "oracle"), &s(&t.env, "1.0.0"));
    publish(&t.env, &r.root, &r.author, "oracle", "1.1.0", DEP_V2);
    // The registry's admin upgrades the registry (here to unrelated code).
    registry::Client::new(&t.env, &r.root).upgrade(&upload(&t.env, DEP_V2));
    assert_eq!(err(t.h.try_repin_named(&d, &s(&t.env, "1.1.0"))), PinlockError::CodeChanged);
}

#[test]
fn repin_named_needs_a_named_pin_and_governance() {
    let t = setup();
    let r = registries(&t.env);
    let plain = deploy_dep(&t.env);
    t.h.pin(&plain);
    assert_eq!(err(t.h.try_repin_named(&plain, &s(&t.env, "1.0.0"))), PinlockError::NotNamed);
    publish(&t.env, &r.root, &r.author, "oracle", "1.0.0", DEP_V1);
    let d = deploy_dep(&t.env);
    t.env.set_auths(&[]);
    assert!(t.h.try_pin_named(&d, &r.root, &s(&t.env, "oracle"), &s(&t.env, "1.0.0")).is_err());
}

// ---------------------------------------------------------------- gaps found in review

#[test]
fn queue_repin_replacing_an_earlier_queue_resets_the_eta() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let v2 = upload(&t.env, DEP_V2);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    let first = t.h.queue_repin(&d, &PinState::Code(v2.clone()));
    warp(&t.env, DELAY - 10);
    let second = t.h.queue_repin(&d, &PinState::Code(v2.clone())); // same state, queued again
    assert_eq!(second, t.env.ledger().timestamp() + DELAY);
    assert!(second > first);
    warp(&t.env, 20); // past the first eta, before the second
    assert!(t.env.ledger().timestamp() >= first);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::RepinPending);
    warp(&t.env, DELAY);
    t.h.check(&d); // the new eta has passed: promoted
    assert_eq!(t.h.get_pin(&d).unwrap().current, PinState::Code(v2));
}

/// A dependency whose instance was archived (its TTL ran out) is not a code
/// change: on protocol 23+ the instance is restored automatically when a
/// transaction uses it, with the same code, so its pin still matches and a
/// guarded call goes through. An upgrade after the restore is refused as usual.
#[test]
fn archived_dependency_instance_is_restored_with_the_same_code_and_still_matches() {
    let t = setup();
    let d = deploy_dep(&t.env);
    t.h.pin(&d);
    let pinned = t.h.get_pin(&d).unwrap().current;
    // Keep the integrator and its pins live, then let the dependency's instance expire.
    let id = t.h.address.clone();
    t.env.as_contract(&id, || {
        t.env.storage().instance().extend_ttl(1, 1_000_000);
        for k in [crate::PinlockKey::PinlockCfg, crate::PinlockKey::PinlockPin(d.clone()), crate::PinlockKey::PinlockSet] {
            t.env.storage().persistent().extend_ttl(&k, 1, 1_000_000);
        }
    });
    use soroban_sdk::testutils::storage::Instance as _;
    let dep_live_until = t.env.ledger().sequence() + t.env.as_contract(&d, || t.env.storage().instance().get_ttl());
    t.env.ledger().with_mut(|l| l.sequence_number = dep_live_until + 10);
    assert!(t.env.ledger().sequence() > dep_live_until, "the dependency's instance is archived");
    t.h.check(&d);
    assert_eq!(t.h.guarded_version(&d), 1);
    assert_eq!(PinState::Code(wasm_hash(&d)), pinned);
    // Restored, then upgraded: refused as usual.
    let v2 = upload(&t.env, DEP_V2);
    dep::Client::new(&t.env, &d).upgrade(&v2);
    assert_eq!(err(t.h.try_check(&d)), PinlockError::CodeChanged);
}

#[test]
fn r9_then_r5_sac_admin_contract_upgraded_then_repinned_after_the_delay() {
    let t = setup();
    let (sac, _) = deploy_sac(&t.env);
    let a = t.env.register(sacadmin::WASM, ());
    StellarAssetClient::new(&t.env, &sac).set_admin(&a);
    t.h.pin(&sac);
    let v2 = upload(&t.env, SACADMIN_V2);
    sacadmin::Client::new(&t.env, &a).upgrade(&v2);
    assert_eq!(err(t.h.try_check(&sac)), PinlockError::AdminCodeChanged); // R9
    let q = t.h.queue_observed(&sac);
    assert_eq!(q.state, PinState::Sac(a.clone(), Executable::Wasm(v2.clone())));
    assert_eq!(err(t.h.try_check(&sac)), PinlockError::RepinPending); // R6 during the delay
    warp(&t.env, DELAY);
    t.h.check(&sac); // R5: promoted
    assert_eq!(t.h.guarded_decimals(&sac), 7);
    assert_eq!(t.h.get_pin(&sac).unwrap().current, PinState::Sac(a, Executable::Wasm(v2)));
}

// ---------------------------------------------------------------- state-machine property test

/// Deterministic xorshift64*: no extra dependency, every run reproducible from its seed.
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
}

/// The test's own model of one dependency's pin, written from the rules in
/// ARCHITECTURE.md (not read back from the library), plus what the
/// invariants need: whether it is in the pinned set and since when it has
/// been inactive (unpinned or retired).
#[derive(Clone, Default)]
struct Ghost {
    pin: Option<pinlock::Pin>,
    in_set: bool,
    inactive_since: Option<u64>,
    /// When the warn mode in force was set: Some(t) from pin_warn (t = pin
    /// time) or from a queued switch (t = queue time + delay).
    warn_from: Option<u64>,
}

#[derive(Debug, PartialEq)]
enum Expect {
    Refuse,
    Accept,
    AcceptWarn,
    Promote,
}

fn model_check(g: &Ghost, obs: &PinState, now: u64) -> Expect {
    use pinlock::{NextPin, PinStatus};
    let Some(p) = &g.pin else { return Expect::Refuse };
    let active = p.status == PinStatus::Active;
    if !active && !matches!(p.next, NextPin::Queued(_)) {
        return Expect::Refuse;
    }
    if active && *obs == p.current {
        return Expect::Accept;
    }
    let warn = p.mode.warns_at(now);
    if let NextPin::Queued(q) = &p.next {
        if q.state == *obs {
            if now < q.eta {
                return if warn { Expect::AcceptWarn } else { Expect::Refuse };
            }
            return Expect::Promote;
        }
    }
    if !active {
        return Expect::Refuse;
    }
    if warn { Expect::AcceptWarn } else { Expect::Refuse }
}

/// Random sequences of every governance operation, dependency upgrades
/// (both directions, so A→B→A too) and time warps around the delay, on three
/// dependencies: two Wasm contracts and a SAC whose admin changes hands
/// (issuer account <-> admin contract) and whose admin contract is upgraded. After every step the library's stored pin must equal the
/// model's, and every check must give the model's answer. Invariants checked
/// on every accepted check, independently of the model's answer:
///  I1 an accepted state is the current pin, or a queued state whose eta has
///     passed, or warn mode (and then exactly one PinlockMismatch is emitted);
///  I2 a queued state is never accepted before its eta (queue time + delay);
///  I3 after unpin or retire, nothing is accepted until a full delay later;
///  I4 Enforce→Warn: warn acceptance only after the delay (or pinned in warn
///     mode from the start);
///  I5 check_pinned / require_pinned refuse (NotPinned) on an empty set.
/// Scale with PINLOCK_PROP_SEQS (default 400 sequences of 60 steps).
#[test]
fn state_machine_property() {
    use pinlock::{NextPin, Pin, PinMode, PinStatus, Queued};
    let seqs: u64 = std::env::var("PINLOCK_PROP_SEQS").ok().and_then(|s| s.parse().ok()).unwrap_or(400);
    const STEPS: u64 = 60;
    let (mut accepted, mut refused, mut promoted, mut warned, mut ops_ok) = (0u64, 0u64, 0u64, 0u64, 0u64);
    let (mut sac_accepted, mut sac_refused) = (0u64, 0u64);
    for seed in 1..=seqs {
        let mut rng = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
        let t = setup();
        let env = &t.env;
        let v1 = upload(env, DEP_V1);
        let v2 = upload(env, DEP_V2);
        // Dependency 2 is a SAC: its admin changes hands (issuer account <->
        // an admin contract) and the admin contract's code is upgraded.
        let (sac, issuer) = deploy_sac(env);
        let sac_admin = env.register(sacadmin::WASM, ());
        let s1 = wasm_hash(&sac_admin);
        let s2 = upload(env, SACADMIN_V2);
        let deps = [deploy_dep(env), deploy_dep(env), sac];
        let mut g = [Ghost::default(), Ghost::default(), Ghost::default()];
        let observe_dep = |k: usize| -> PinState {
            if k < 2 {
                return PinState::Code(wasm_hash(&deps[k]));
            }
            let admin = StellarAssetClient::new(env, &deps[2]).admin();
            let exec = admin.executable().expect("the SAC admin exists");
            PinState::Sac(admin, exec)
        };
        let now = || env.ledger().timestamp();
        let ctx = |step: u64, what: &str| std::format!("seed {seed} step {step}: {what}");

        for step in 0..STEPS {
            let i = rng.below(3) as usize;
            let d = deps[i].clone();
            let op = rng.below(14);
            match op {
                0 | 1 => {
                    // pin / pin_warn
                    let warn = op == 1;
                    let r = if warn { t.h.try_pin_warn(&d).is_ok() } else { t.h.try_pin(&d).is_ok() };
                    assert_eq!(r, g[i].pin.is_none(), "{}", ctx(step, "pin precondition"));
                    if r {
                        g[i].pin = Some(Pin { current: observe_dep(i), next: NextPin::None, status: PinStatus::Active, mode: if warn { PinMode::Warn } else { PinMode::Enforce } });
                        g[i].in_set = true;
                        g[i].warn_from = if warn { Some(now()) } else { None };
                    }
                }
                2 | 3 => {
                    // queue_repin(random version) / queue_observed
                    let state = if op != 2 {
                        observe_dep(i)
                    } else if i < 2 {
                        PinState::Code(if rng.below(2) == 0 { v1.clone() } else { v2.clone() })
                    } else {
                        [
                            PinState::Sac(issuer.clone(), Executable::Account),
                            PinState::Sac(sac_admin.clone(), Executable::Wasm(s1.clone())),
                            PinState::Sac(sac_admin.clone(), Executable::Wasm(s2.clone())),
                        ][rng.below(3) as usize].clone()
                    };
                    let r = if op == 2 { t.h.try_queue_repin(&d, &state).is_ok() } else { t.h.try_queue_observed(&d).is_ok() };
                    assert_eq!(r, g[i].pin.is_some(), "{}", ctx(step, "queue precondition"));
                    if r {
                        let p = g[i].pin.as_mut().unwrap();
                        if let PinStatus::Retired(_) = p.status {
                            p.status = PinStatus::Unpinned(now());
                            g[i].in_set = true;
                            g[i].inactive_since = Some(now());
                        }
                        p.next = NextPin::Queued(Queued { state, eta: now() + DELAY });
                    }
                }
                4 => {
                    let r = t.h.try_cancel_repin(&d).is_ok();
                    assert_eq!(r, matches!(g[i].pin.as_ref().map(|p| &p.next), Some(NextPin::Queued(_))), "{}", ctx(step, "cancel_repin precondition"));
                    if r { g[i].pin.as_mut().unwrap().next = NextPin::None; }
                }
                5 => {
                    let r = t.h.try_unpin(&d).is_ok();
                    assert_eq!(r, g[i].pin.as_ref().is_some_and(|p| p.status == PinStatus::Active), "{}", ctx(step, "unpin precondition"));
                    if r {
                        let p = g[i].pin.as_mut().unwrap();
                        p.status = PinStatus::Unpinned(now());
                        p.mode = PinMode::Enforce;
                        if matches!(p.next, NextPin::Queued(_)) { p.next = NextPin::None; }
                        g[i].inactive_since = Some(now());
                        g[i].warn_from = None;
                    }
                }
                6 => {
                    let r = t.h.try_queue_retire(&d).is_ok();
                    assert_eq!(r, g[i].pin.as_ref().is_some_and(|p| !matches!(p.status, PinStatus::Retired(_))), "{}", ctx(step, "queue_retire precondition"));
                    if r { g[i].pin.as_mut().unwrap().next = NextPin::Retire(now() + DELAY); }
                }
                7 => {
                    let r = t.h.try_retire(&d).is_ok();
                    let due = matches!(g[i].pin.as_ref().map(|p| &p.next), Some(NextPin::Retire(eta)) if now() >= *eta);
                    assert_eq!(r, due, "{}", ctx(step, "retire only after the delay"));
                    if r {
                        let p = g[i].pin.as_mut().unwrap();
                        p.status = PinStatus::Retired(now());
                        p.next = NextPin::None;
                        p.mode = PinMode::Enforce;
                        g[i].in_set = false;
                        g[i].inactive_since = Some(now());
                        g[i].warn_from = None;
                    }
                }
                8 => {
                    let r = t.h.try_queue_warn(&d).is_ok();
                    assert_eq!(r, g[i].pin.as_ref().is_some_and(|p| p.status == PinStatus::Active), "{}", ctx(step, "queue_warn precondition"));
                    if r {
                        let p = g[i].pin.as_mut().unwrap();
                        if p.mode == PinMode::Enforce {
                            p.mode = PinMode::EnforceUntil(now() + DELAY);
                            g[i].warn_from = Some(now() + DELAY);
                        }
                    }
                }
                9 => {
                    let r = t.h.try_set_enforce(&d).is_ok();
                    assert_eq!(r, g[i].pin.is_some(), "{}", ctx(step, "set_enforce precondition"));
                    if r {
                        g[i].pin.as_mut().unwrap().mode = PinMode::Enforce;
                        g[i].warn_from = None;
                    }
                }
                10 => {
                    if i < 2 {
                        // the dependency upgrades (or downgrades back)
                        let to = if wasm_hash(&d) == v1 { v2.clone() } else { v1.clone() };
                        dep::Client::new(env, &d).upgrade(&to);
                    } else if rng.below(2) == 0 {
                        // the SAC's admin changes hands (issuer <-> admin contract)
                        let sc = StellarAssetClient::new(env, &d);
                        let to = if sc.admin() == issuer { sac_admin.clone() } else { issuer.clone() };
                        sc.set_admin(&to);
                    } else {
                        // the admin contract's code is upgraded (or back)
                        let to = if wasm_hash(&sac_admin) == s1 { s2.clone() } else { s1.clone() };
                        sacadmin::Client::new(env, &sac_admin).upgrade(&to);
                    }
                }
                11 => {
                    // time warp around the delay
                    let secs = [0, 1, DELAY - 1, DELAY, DELAY + 1, rng.below(2 * DELAY)][rng.below(6) as usize];
                    warp(env, secs);
                }
                12 => {
                    // check one dependency
                    let obs = observe_dep(i);
                    let want = model_check(&g[i], &obs, now());
                    let got = t.h.try_check(&d);
                    let mism = mismatch_events(env);
                    let ok = got.is_ok();
                    assert_eq!(ok, want != Expect::Refuse, "{} (model {want:?}, library {got:?})", ctx(step, "check"));
                    if i == 2 { if ok { sac_accepted += 1 } else { sac_refused += 1 } }
                    if ok {
                        accepted += 1;
                        let p = g[i].pin.clone().unwrap();
                        let matured = matches!(&p.next, NextPin::Queued(q) if q.state == obs && now() >= q.eta);
                        let warn_ok = g[i].warn_from.is_some_and(|w| w <= now());
                        // I1
                        assert!((p.status == PinStatus::Active && obs == p.current) || matured || warn_ok, "{}", ctx(step, "I1 accepted a state that is neither current nor a matured queued state"));
                        // I2
                        if let NextPin::Queued(q) = &p.next {
                            if q.state == obs && obs != p.current && !warn_ok { assert!(now() >= q.eta, "{}", ctx(step, "I2 accepted before eta")); }
                        }
                        // I3
                        if p.status != PinStatus::Active {
                            assert!(now() >= g[i].inactive_since.unwrap() + DELAY, "{}", ctx(step, "I3 accepted without the full delay after unpin/retire"));
                        }
                        match want {
                            Expect::AcceptWarn => {
                                // I4 + the event
                                assert!(warn_ok, "{}", ctx(step, "I4 warn before the delay"));
                                assert_eq!(mism, std::vec![(p.current.clone(), obs.clone())], "{}", ctx(step, "one PinlockMismatch"));
                                warned += 1;
                            }
                            Expect::Promote => {
                                let gp = g[i].pin.as_mut().unwrap();
                                gp.current = obs.clone();
                                gp.next = NextPin::None;
                                gp.status = PinStatus::Active;
                                g[i].in_set = true;
                                promoted += 1;
                                assert!(mism.is_empty());
                            }
                            _ => assert!(mism.is_empty(), "{}", ctx(step, "no event on a plain accept")),
                        }
                    } else {
                        refused += 1;
                    }
                }
                _ => {
                    // check_pinned (what require_pinned runs)
                    let set: std::vec::Vec<usize> = (0..3).filter(|&k| g[k].in_set).collect();
                    let got = t.h.try_check_pinned();
                    if set.is_empty() {
                        // I5
                        assert_eq!(err(got), PinlockError::NotPinned, "{}", ctx(step, "I5 empty set must fail closed"));
                        refused += 1;
                    } else {
                        let wants: std::vec::Vec<Expect> = set.iter().map(|&k| model_check(&g[k], &observe_dep(k), now())).collect();
                        let ok = wants.iter().all(|w| *w != Expect::Refuse);
                        assert_eq!(got.is_ok(), ok, "{} (model {wants:?})", ctx(step, "check_pinned"));
                        if ok {
                            accepted += 1;
                            for (&k, w) in set.iter().zip(&wants) {
                                if *w == Expect::Promote {
                                    let obs = observe_dep(k);
                                    let gp = g[k].pin.as_mut().unwrap();
                                    gp.current = obs;
                                    gp.next = NextPin::None;
                                    gp.status = PinStatus::Active;
                                    promoted += 1;
                                }
                            }
                        } else {
                            refused += 1;
                        }
                    }
                }
            }
            ops_ok += 1;
            // After every step: the library's stored pins and pinned set equal the model's.
            for k in 0..3 {
                assert_eq!(t.h.get_pin(&deps[k]), g[k].pin, "{}", ctx(step, "stored pin == model"));
                assert_eq!(t.h.pinned().contains(&deps[k]), g[k].in_set, "{}", ctx(step, "pinned set == model"));
            }
        }
    }
    std::println!(
        "PINLOCK_PROP {seqs} sequences x {STEPS} steps = {} steps: {accepted} accepted checks ({promoted} promotions, {warned} warn), {refused} refused; SAC dependency: {sac_accepted} accepted, {sac_refused} refused",
        ops_ok
    );
    assert_eq!(ops_ok, seqs * STEPS);
    assert!(promoted > 0 && warned > 0 && refused > 0, "the random walk must reach promotions, warn accepts and refusals");
    assert!(sac_accepted > 0 && sac_refused > 0, "the random walk must accept and refuse the SAC dependency");
}
