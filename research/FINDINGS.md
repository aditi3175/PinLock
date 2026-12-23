# Stellar mainnet permission research: findings

Read on 2026-12-15, around ledger 66,010,295 (protocol 30), with re-reads on Dec 17–18.
Sources: Horizon (`horizon.stellar.org`) and Soroban RPC (`mainnet.sorobanrpc.com`).
Nothing here was signed or submitted. Every "can" below comes from a read of on-chain state or
from `simulateTransaction`, which reports which signatures a call needs without running it on chain.

What the chain cannot show: how a key is stored. A single-key account could sit in an HSM or behind
a custodian's internal approval process. The findings are about **on-chain** control, not about
anyone's intent or operational security.

## Across the top 394 assets

For a classic Stellar asset, wallets and explorers show the **issuer account**: its flags and its signers.
On Soroban, the asset's Stellar Asset Contract (SAC) has its own `Admin`, which can `mint`,
`clawback` and `set_authorized` (freeze). For 14 of the top 394 assets, that admin **is not the issuer**.
It's a separate contract with its own roles.

- 394 − 52 = 342 scanned assets aren't `auth_immutable`, so their issuers can still turn on
  freezing (AUTH_REVOCABLE) at any time.

Reproduce: `node scan_assets.mjs && node sac_admin.mjs && node admins.mjs && node roles.mjs && node keys.mjs`

## Named issuers

Mainnet scan results for named issuers are held until disclosure with that issuer is complete. On-chain key counts don't show off-chain controls, and may be by design.

<!-- published issuers are added below by `npm run findings:restore` -->
