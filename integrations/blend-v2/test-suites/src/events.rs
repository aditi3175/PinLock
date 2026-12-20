// SDK 30 compat (Pinlock fork): `env.events().all()` returned
// `Vec<(Address, Vec<Val>, Val)>` up to soroban-sdk 22; from 23 it returns
// `ContractEvents` (XDR). This rebuilds the old list so the tests' assertions
// stay exactly as upstream wrote them.
use soroban_sdk::{
    testutils::Events,
    xdr::{self, ScAddress, ScVal},
    Address, Env, TryFromVal, Val, Vec,
};

pub fn all_events(e: &Env) -> Vec<(Address, Vec<Val>, Val)> {
    let mut out = Vec::new(e);
    for ev in e.events().all().events() {
        if ev.type_ != xdr::ContractEventType::Contract {
            continue;
        }
        let id = ev.contract_id.clone().expect("contract event without a contract id");
        let addr = Address::try_from_val(e, &ScVal::Address(ScAddress::Contract(id))).unwrap();
        let xdr::ContractEventBody::V0(body) = &ev.body;
        let mut topics = Vec::new(e);
        for t in body.topics.iter() {
            topics.push_back(Val::try_from_val(e, t).unwrap());
        }
        out.push_back((addr, topics, Val::try_from_val(e, &body.data).unwrap()));
    }
    out
}
