#![cfg(test)]
//! Pinlock fork: the pool's oracle pin, on the real pool Wasm.
//!
//! "Oracle upgrade" here: the oracle address is re-registered with different
//! code (the same mock oracle Wasm plus a custom section, so it still serves
//! prices but has a new code hash), then its prices are set again. That is
//! what Pinlock observes on-chain after an upgrade: same address, new code.
use pool::{FlashLoan, PoolDataKey, PoolPinlockClient, Request, RequestType};
use sep_40_oracle::testutils::{Asset, MockPriceOracleWASM};
use soroban_sdk::{
    testutils::{Events, Ledger as _},
    map, vec as svec,
    xdr::{ContractEventBody, ScSymbol, ScVal},
    testutils::Address as _,
    Address, Env, Error, Symbol, Vec,
};
use test_suites::{
    create_fixture_with_data,
    moderc3156::create_flashloan_receiver,
    test_fixture::SCALAR_7,
    test_fixture::{TestFixture, TokenIndex},
};

const DELAY: u64 = 3_600;
const CODE_CHANGED: u32 = 7007; // pinlock::PinlockError::CodeChanged

/// The mock oracle's Wasm with one extra custom section: same behaviour, new hash.
fn oracle_v2_wasm() -> std::vec::Vec<u8> {
    let mut w = MockPriceOracleWASM.to_vec();
    let name = b"pinlock-v2";
    w.push(0); // custom section id
    w.push((1 + name.len() + 1) as u8); // section size (fits one LEB128 byte)
    w.push(name.len() as u8);
    w.extend_from_slice(name);
    w.push(1); // payload
    w
}

/// Swap the oracle's code (see the module doc) and restore its prices.
fn upgrade_oracle(f: &TestFixture) {
    let e = &f.env;
    let v2 = oracle_v2_wasm();
    e.register_at(&f.oracle.address, v2.as_slice(), ());
    f.oracle.set_data(
        &f.bombadil,
        &Asset::Other(Symbol::new(e, "USD")),
        &svec![
            e,
            Asset::Stellar(f.tokens[TokenIndex::WETH].address.clone()),
            Asset::Stellar(f.tokens[TokenIndex::USDC].address.clone()),
            Asset::Stellar(f.tokens[TokenIndex::XLM].address.clone()),
            Asset::Stellar(f.tokens[TokenIndex::STABLE].address.clone()),
        ],
        &7,
        &300,
    );
    set_prices(f);
}

fn set_prices(f: &TestFixture) {
    f.oracle.set_price_stable(&svec![
        &f.env,
        2000_0000000, // eth
        1_0000000,    // usdc
        0_1000000,    // xlm
        1_0000000,    // stable
    ]);
}

/// A small borrow: it checks health, so it reads oracle prices.
fn borrow(f: &TestFixture) -> Vec<Request> {
    svec![
        &f.env,
        Request {
            request_type: RequestType::Borrow as u32,
            address: f.tokens[TokenIndex::STABLE].address.clone(),
            amount: 10 * 10i128.pow(6),
        },
    ]
}

fn mismatches(e: &Env, pool: &Address) -> usize {
    let topic = ScVal::Symbol(ScSymbol("pinlock_mismatch".try_into().unwrap()));
    e.events()
        .all()
        .filter_by_contract(pool)
        .events()
        .iter()
        .filter(|ev| {
            let ContractEventBody::V0(b) = &ev.body;
            b.topics.first() == Some(&topic)
        })
        .count()
}

fn jump(f: &TestFixture, secs: u64) {
    f.jump(secs);
    set_prices(f); // keep the oracle's prices fresh (the pool refuses prices over a day old)
}

#[test]
fn test_pinlock_enforce_refuses_a_changed_oracle_until_repinned() {
    let f = create_fixture_with_data(true);
    let frodo = &f.users[0];
    let pool = &f.pools[0].pool;
    let pin = PoolPinlockClient::new(&f.env, &pool.address);

    pin.pinlock_init(&DELAY);
    pin.pinlock_pin_oracle(&false);
    pool.submit(frodo, frodo, frodo, &borrow(&f)); // pins match: goes through

    upgrade_oracle(&f);
    let r = pool.try_submit(frodo, frodo, frodo, &borrow(&f));
    assert_eq!(r.err(), Some(Ok(Error::from_contract_error(CODE_CHANGED))));

    // Governance accepts the new code; refused until the delay has passed.
    let q = pin.pinlock_queue_observed();
    assert_eq!(q.eta, f.env.ledger().timestamp() + DELAY);
    assert!(pool.try_submit(frodo, frodo, frodo, &borrow(&f)).is_err());
    jump(&f, DELAY + 1);
    pool.submit(frodo, frodo, frodo, &borrow(&f)); // re-pin promoted: goes through
}

#[test]
fn test_pinlock_warn_lets_the_call_through_and_reports_it() {
    let f = create_fixture_with_data(true);
    let frodo = &f.users[0];
    let pool = &f.pools[0].pool;
    let pin = PoolPinlockClient::new(&f.env, &pool.address);

    pin.pinlock_init(&DELAY);
    pin.pinlock_pin_oracle(&true); // warn mode

    pool.submit(frodo, frodo, frodo, &borrow(&f));
    assert_eq!(mismatches(&f.env, &pool.address), 0);

    upgrade_oracle(&f);
    pool.submit(frodo, frodo, frodo, &borrow(&f)); // goes through...
    assert_eq!(mismatches(&f.env, &pool.address), 1); // ...and the pool reports it

    // Switching to enforce is immediate.
    pin.pinlock_set_enforce();
    let r = pool.try_submit(frodo, frodo, frodo, &borrow(&f));
    assert_eq!(r.err(), Some(Ok(Error::from_contract_error(CODE_CHANGED))));
}

#[test]
fn test_pinlock_is_opt_in_and_admin_gated() {
    let f = create_fixture_with_data(true);
    let frodo = &f.users[0];
    let pool = &f.pools[0].pool;
    let pin = PoolPinlockClient::new(&f.env, &pool.address);

    // Not opted in: a changed oracle is not checked (upstream behaviour).
    upgrade_oracle(&f);
    pool.submit(frodo, frodo, frodo, &borrow(&f));
    assert_eq!(pin.pinlock_oracle_pin(), None);

    // Only the pool admin can opt in.
    f.env.mock_auths(&[]);
    assert!(pin.try_pinlock_init(&DELAY).is_err());
}

/// For a lending pool, a changed oracle must not halt liquidations: only new
/// risk is refused. After an oracle upgrade (enforce mode): a new borrow and a
/// collateral withdrawal by a user with debt are refused (#7007); a repay goes
/// through; creating a user liquidation and filling it (both read prices and
/// check health) go through, each emitting one PinlockMismatch from the pool.
#[test]
fn test_pinlock_changed_oracle_refuses_new_risk_but_not_liquidations() {
    let f = create_fixture_with_data(true);
    let e = &f.env;
    let frodo = &f.users[0];
    let pool = &f.pools[0].pool;
    let pin = PoolPinlockClient::new(e, &pool.address);

    // Samwise: $1k STABLE collateral, borrows XLM close to his limit.
    let samwise = Address::generate(e);
    f.tokens[TokenIndex::STABLE].mint(&samwise, &(1100 * 10i128.pow(6)));
    f.tokens[TokenIndex::XLM].mint(&samwise, &(10000 * SCALAR_7));
    pool.submit(&samwise, &samwise, &samwise, &svec![
        e,
        Request { request_type: RequestType::SupplyCollateral as u32, address: f.tokens[TokenIndex::STABLE].address.clone(), amount: 1000 * 10i128.pow(6) },
        Request { request_type: RequestType::Borrow as u32, address: f.tokens[TokenIndex::XLM].address.clone(), amount: 6075 * SCALAR_7 },
    ]);

    pin.pinlock_init(&DELAY);
    pin.pinlock_pin_oracle(&false); // enforce
    upgrade_oracle(&f);
    let xlm_up = |f: &TestFixture| f.oracle.set_price_stable(&svec![&f.env, 2000_0000000, 1_0000000, 0_1200000, 1_0000000]);
    xlm_up(&f); // XLM +20%: Samwise is now liquidatable

    // New risk is refused.
    let refused = Some(Ok(Error::from_contract_error(CODE_CHANGED)));
    assert_eq!(pool.try_submit(frodo, frodo, frodo, &borrow(&f)).err(), refused);
    let withdraw = svec![e, Request { request_type: RequestType::WithdrawCollateral as u32, address: f.tokens[TokenIndex::STABLE].address.clone(), amount: 1 }];
    assert_eq!(pool.try_submit(&samwise, &samwise, &samwise, &withdraw).err(), refused);

    // Reducing risk is not: a repay goes through (it reads no price, so no event).
    let repay = svec![e, Request { request_type: RequestType::Repay as u32, address: f.tokens[TokenIndex::XLM].address.clone(), amount: 1 * SCALAR_7 }];
    pool.submit(&samwise, &samwise, &samwise, &repay);
    assert_eq!(mismatches(e, &pool.address), 0);

    // Liquidation is not halted: the auction is created (it reads prices and Samwise's health)...
    let xlm = f.tokens[TokenIndex::XLM].address.clone();
    let stable = f.tokens[TokenIndex::STABLE].address.clone();
    pool.new_auction(&0, &samwise, &svec![e, xlm], &svec![e, stable], &50);
    assert_eq!(mismatches(e, &pool.address), 1);
    assert!(pool.try_get_auction(&0, &samwise).is_ok());

    // ...and filled by Frodo, whose own health is checked at the oracle's prices.
    f.jump_with_sequence(200 * 5);
    xlm_up(&f);
    let fill = svec![e, Request { request_type: RequestType::FillUserLiquidationAuction as u32, address: samwise.clone(), amount: 100 }];
    pool.submit(frodo, frodo, frodo, &fill);
    assert_eq!(mismatches(e, &pool.address), 1);
    assert!(pool.try_get_auction(&0, &samwise).is_err(), "auction filled");
}

/// A flash loan is a new borrow: refused after an oracle change (it works
/// before the change, so the change is what refuses it). A collateral
/// withdrawal by a user with no debt is not new risk and still goes through.
#[test]
fn test_pinlock_changed_oracle_refuses_flash_loans_not_debt_free_withdrawals() {
    let f = create_fixture_with_data(true);
    let e = &f.env;
    let pool = &f.pools[0].pool;
    let pin = PoolPinlockClient::new(e, &pool.address);
    let xlm = &f.tokens[TokenIndex::XLM];
    let stable = &f.tokens[TokenIndex::STABLE];
    let (receiver, _) = create_flashloan_receiver(e);

    let samwise = Address::generate(e);
    xlm.mint(&samwise, &(2_000 * SCALAR_7));
    stable.mint(&samwise, &(200 * 10i128.pow(6)));
    let until = e.ledger().sequence() + 17280;
    xlm.approve(&samwise, &pool.address, &i128::MAX, &until);
    stable.approve(&samwise, &pool.address, &i128::MAX, &until);
    let loan = FlashLoan { contract: receiver.clone(), asset: xlm.address.clone(), amount: 1_000 * SCALAR_7 };
    let requests = svec![
        e,
        Request { request_type: RequestType::SupplyCollateral as u32, address: stable.address.clone(), amount: 50 * 10i128.pow(6) },
        Request { request_type: RequestType::Repay as u32, address: xlm.address.clone(), amount: 1_000 * SCALAR_7 },
    ];

    // A debt-free user with collateral (for the withdrawal below).
    let pippin = Address::generate(e);
    stable.mint(&pippin, &(100 * 10i128.pow(6)));
    let collateral = svec![e, Request { request_type: RequestType::SupplyCollateral as u32, address: stable.address.clone(), amount: 100 * 10i128.pow(6) }];
    pool.submit(&pippin, &pippin, &pippin, &collateral);

    pin.pinlock_init(&DELAY);
    pin.pinlock_pin_oracle(&false); // enforce
    pool.flash_loan(&samwise, &loan, &requests); // oracle unchanged: allowed

    upgrade_oracle(&f);
    assert_eq!(
        pool.try_flash_loan(&samwise, &loan, &requests).err(),
        Some(Ok(Error::from_contract_error(CODE_CHANGED))),
        "a flash loan is new risk"
    );

    let withdraw = svec![e, Request { request_type: RequestType::WithdrawCollateral as u32, address: stable.address.clone(), amount: 100 * 10i128.pow(6) }];
    pool.submit(&pippin, &pippin, &pippin, &withdraw);
    // b-token rounding can leave the last unit behind
    assert!(stable.balance(&pippin) >= 100 * 10i128.pow(6) - 1, "debt-free withdrawal goes through");
}

/// A bad-debt auction reads prices through the same non-halting path as
/// liquidations: after an oracle change it is still created, with one
/// PinlockMismatch event.
#[test]
fn test_pinlock_changed_oracle_still_creates_bad_debt_auctions() {
    let f = create_fixture_with_data(true);
    let e = &f.env;
    let pool_fixture = &f.pools[0];
    let pool = &pool_fixture.pool;
    let pin = PoolPinlockClient::new(e, &pool.address);
    let stable = f.tokens[TokenIndex::STABLE].address.clone();

    // Give the backstop bad debt (STABLE liabilities), as the upstream bad-debt test does.
    let idx = pool_fixture.reserves[&TokenIndex::STABLE];
    let mut positions = pool.get_positions(&f.backstop.address);
    positions.liabilities = map![e, (idx, 100 * 10i128.pow(6))];
    e.as_contract(&pool.address, || {
        e.storage().persistent().set(&PoolDataKey::Positions(f.backstop.address.clone()), &positions);
    });

    pin.pinlock_init(&DELAY);
    pin.pinlock_pin_oracle(&false); // enforce
    upgrade_oracle(&f);

    let auction = pool.new_auction(&1, &f.backstop.address, &svec![e, stable.clone()], &svec![e, f.lp.address.clone()], &100);
    assert_eq!(auction.bid.get(stable), Some(100 * 10i128.pow(6)));
    assert_eq!(mismatches(e, &pool.address), 1);
}

/// Measured cost of the guard: the same borrow on the same pool Wasm, before
/// and after opting in. Printed with --nocapture; recorded in docs/CLAIMS.md.
#[test]
fn test_pinlock_guard_cost() {
    let f = create_fixture_with_data(true);
    let frodo = &f.users[0];
    let pool = &f.pools[0].pool;
    let pin = PoolPinlockClient::new(&f.env, &pool.address);

    pool.submit(frodo, frodo, frodo, &borrow(&f)); // warm-up
    pool.submit(frodo, frodo, frodo, &borrow(&f));
    let off = f.env.cost_estimate().resources();
    let off_fee = f.env.cost_estimate().fee();

    pin.pinlock_init(&DELAY);
    pin.pinlock_pin_oracle(&false);
    pool.submit(frodo, frodo, frodo, &borrow(&f));
    let on = f.env.cost_estimate().resources();
    let on_fee = f.env.cost_estimate().fee();

    std::println!(
        "PINLOCK_COST borrow: instructions {} -> {} (+{}), mem_bytes {} -> {}, read entries {} -> {}, write entries {} -> {}, fee {} -> {} (+{}) stroops",
        off.instructions,
        on.instructions,
        on.instructions - off.instructions,
        off.mem_bytes,
        on.mem_bytes,
        off.disk_read_entries + off.memory_read_entries,
        on.disk_read_entries + on.memory_read_entries,
        off.write_entries,
        on.write_entries,
        off_fee.total,
        on_fee.total,
        on_fee.total - off_fee.total
    );
    assert!(on.instructions > off.instructions);
}
