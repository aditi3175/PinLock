# Stellar mainnet permission research: findings

Read on 2026-12-15, around ledger 66,010,295 (protocol 30).
Sources: Horizon (`horizon.stellar.org`) and Soroban RPC (`mainnet.sorobanrpc.com`).
Nothing here was signed or submitted. Every "can" below comes from a read of on-chain state or
from `simulateTransaction`, which reports which signatures a call needs without running it on chain.

What the chain cannot show: how a key is stored. A single-key account could sit in an HSM or behind
a custodian's internal approval process. The findings are about **on-chain** control, not about
anyone's intent or operational security.

## Finding 1: Wallets show the wrong keys. The real admin is a separate contract (14 assets)

For a classic Stellar asset, wallets and explorers show the **issuer account**: its flags and its signers.
On Soroban, the asset's Stellar Asset Contract (SAC) has its own `Admin`, which can `mint`,
`clawback` and `set_authorized` (freeze). For 14 of the top 394 assets, that admin **is not the issuer**.
It's a separate contract with its own roles.

| Asset | Issuer as shown by explorers | Actual SAC admin | Who controls the admin |
|---|---|---|---|
| USDY (Ondo) | 1 key | `CCD3RTQ4…` | owner **1 key** (`GDJGIQ2C…`) can grant itself UPGRADER and CLAWBACK |

In fact its token contract is still controlled by an admin contract that has `mint`, `clawback`,
`set_authorized` and `upgrade`.

Reproduce: `node scan_assets.mjs && node sac_admin.mjs && node admins.mjs && node roles.mjs && node keys.mjs`


For a managed vault this may well be by design: deploying funds to strategies is what an operator does.

- Horizon (re-read Dec 18): about 95.5M asset A exist on Stellar. 82.5M sit in 98 contracts. (Dec 15: 68.0M, with 55.0M in 97 contracts.)
- The **asset B asset A vault** `C…` (`asset B`)
  which has **1 signer and thresholds 0/0/0**.
    "Wallet" subaccount, itself a single-key account (1 signer, thresholds 0/0/0).
  - `upgrade(<wasm>, op)` → **succeeds**.
- The same calls with any other operator fail with `Error(Contract, #1)`.

Reproduce: `node holders.mjs asset A GDQE7IXJ4HUHV6RQHIUPRJSEZE4DRS5WY577O2FY6YQ5LVWZ7JZTU2V5 && node ident.mjs C… && node simvault.mjs`

## Finding 3: Single-key upgrade or role-grant paths on regulated assets

- USDY admin `grant_role(owner, UPGRADER_ROLE | CLAWBACK_ROLE, owner)`: the simulation requires only
  `GDJGIQ2C…` (1 signer). Nobody holds UPGRADER or CLAWBACK today, but the owner can grant them
  to itself at any moment.

Reproduce: `node simup.mjs && node grant.mjs`

## Closed 2026-12-18 (mainnet ledgers 66,064,472–66,064,535)

Reproduce everything below with `npx tsx research/close_claims.mts` (writes `research/claims.json`) and `npm run scan -- asset G` / `asset D:GATI…` / `CCNOV6XV…`. Reads and simulation only.

- *Proven by simulation:* `blocklist` succeeds with only `GBEWBMSC…MZCF`'s signature.
- *Keys:* that account is 1 on-chain key (master only).

- *What it is:* a LayerZero OneSig multisig contract.
- *Read from the contract's getters (not simulated):* `threshold() = 3`, `total_signers() = 5`. The signers are 20-byte (EVM-style) keys checked by the contract itself in `__check_auth`, not Stellar accounts.
- *Executors:* none (`executor_required = false`).
- *Summary:* 3 of 5 contract-checked keys.

- *What it is:* a propose/vote multisig contract (`propose`, `vote`, `invoke`).
- *Read from its `Config` storage:* 9 owner accounts, threshold 5. Each owner account is 1 on-chain key.
- *No upgrade function:* that admin contract's spec has none.
- *Summary:* 5 of 9 owner accounts.


| Controller | Kind | Capacity | Refill | Can mint to | `mint` proven, needs |
|---|---|---|---|---|---|
| `C…` | contract | 200,000,000 asset A | 2,315 / s | **any address** | `C…` (the contract) |

- *Why earlier runs showed "not proven":* the placeholder recipient wasn't allowlisted.

**What `C…` and `CCQLLRE5…` are** (from their contract specs).
- *`C…`:* a LayerZero OFT (cross-chain token) contract for asset A. Its spec includes `send`, `quote_oft`, `lz_receive`, `set_peer`, rate limits and fee settings.
- *`CCQLLRE5…`:* the LayerZero endpoint (`send_compose`, `skip`, `nilify`, nonces, send libraries). The OFT contracts of asset A, USDY, asset D and asset E all point to it.

## Open threads (not yet checked)
- USDx/GBPx admin contract `CCUN4RXU…` reports `panic_mode: true`. What is it, and does it matter?
- 394 − 52 = 342 scanned assets aren't `auth_immutable`, so their issuers can still turn on
  freezing (AUTH_REVOCABLE) at any time.

## Disclosure
Before publishing, tell asset B, asset A and Ondo what this shows. Describe it as on-chain control
concentration, not as an exploit.
