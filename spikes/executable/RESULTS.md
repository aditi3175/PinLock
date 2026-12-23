# Spike: can a contract see another contract's code change on-chain?

Run on Stellar testnet, 2026-12-17, soroban-sdk 30.0.0, stellar-cli 30.1.0.
Script: `run_testnet.sh`. Full output: `run_log.txt`.

Contracts:
- `probe` (CDXUVG34ED4LBWBHABRCJPZICXRXT3JLKPRP5QAAD6C6XBEYXTV2XRUG): `exec`, `pin`, `guarded`
- `target` v1 hash 896e84d6…f28e, v2 hash 061f9a0c…28f6
- `manager` (CBV67X6O…GQJX): owns CAP-0085 executable ref tag `fleet`
- fleet member CC6EI5KB…DB42 deployed with an external ref to `manager`/`fleet`

| Case | `Address::executable()` returned | Pinned call (`guarded`) |
|---|---|---|
| G account | `Account` | n/a |
| Native SAC | `StellarAsset` | n/a |
| Valid but undeployed C address | `None` | n/a |
| Direct Wasm contract, before upgrade | `Wasm(896e…)` | returned 1 |
| Same contract after `update_current_contract_wasm` to v2 | `Wasm(061f…)` | **refused, Error(Contract, #3)** |
| CAP-0085 fleet member, tag → v1 | `Wasm(896e…)` (resolved, not the ref) | returned 1 |
| Same member after owner re-points tag → v2 (member itself untouched) | `Wasm(061f…)` | **refused, Error(Contract, #3)** |

Conclusions:
1. A contract can read another contract's current Wasm hash on-chain, in the same transaction as the call.
2. CAP-0085 fleet upgrades are visible: the lookup resolves the reference, so a re-point by the owner shows as a new hash even though the member contract had no transaction of its own.
3. SACs return only `StellarAsset`. Their code can't change, so a pin on a SAC never trips. To catch admin changes for SAC tokens, a guard must also pin the SAC admin address and that admin contract's hash (not tested here).
4. The refusals above were caught in simulation, so the CLI did not submit them. To get an on-chain failed tx hash for a demo, submit without simulation-gating.

Not tested: reading a SAC's admin from another contract (SAC `admin()` call), behaviour across the same transaction as an upgrade, gas cost at scale.

## Part 2: pinning a SAC's admin and the admin's code (2026-12-17)

Script: `run_sac.sh`. Output: `run_sac_log.txt`.
probe2 CDTOK3XL…VXEI, test asset SPK (SAC CDE72OOU…2TNB), admin contracts A CBMME75K…2C7K and B CCSIVK62…UOQQ (both deployed from sacadmin v1).

The probe reads the admin with the SAC's own `admin()` function, then calls `admin.executable()`. It pins both. `guarded_token` checks both, then calls `decimals()`.

| Step | Admin read on-chain | `guarded_token` |
|---|---|---|
| Admin = issuer G account, pinned | G…, `Account` | returned 7 |
| Issuer `set_admin` → contract A | A, `Wasm(0e1f…)` | **refused, #4 AdminChanged** |
| Re-pin with A | A, `Wasm(0e1f…)` | returned 7 |
| A upgrades its own code to v2 | A, `Wasm(bedf…)` | **refused, #5 AdminCodeChanged** |
| Re-pin, then A hands admin to B | B, `Wasm(0e1f…)` | **refused, #4 AdminChanged** |

Notes:
- The last row matters: B runs the *same* code A originally had. A hash-only pin would have passed it. Pinning the address as well catches it.
- Reading `admin()` costs one extra cross-contract call per guarded call.
- Not caught: changes *inside* an admin contract that alter neither its code nor its address, for example granting a new minter or blocklister role in its storage. Role-based admin contracts work this way. Those need role-getter pins (fingerprint) or an off-chain scan: Pinlock Scan shows the role holders (re-run it to see changes).
