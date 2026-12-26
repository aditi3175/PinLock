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

Reproduce: `node scan_assets.mjs && node sac_admin.mjs && node admins.mjs && node roles.mjs`

## Named issuers

Mainnet scan results for named issuers are held until disclosure with that issuer is complete. On-chain key counts don't show off-chain controls, and may be by design.

Of the other issuers' contracts we simulated in detail, 2 have a role where a single on-chain key can move funds or approve an upgrade (issuers not named; off-chain controls aren't visible on-chain). Per-issuer proofs are kept private until each issuer agrees to be named.

<!-- published issuers are added below by `npm run findings:restore` -->

### USDY (Ondo)

Read Dec 15–18. Reads and simulation only. On-chain key counts don't show off-chain controls, and may be by design. Ondo's published Security Philosophy describes controls beyond on-chain permissions: [ondo.finance/blog/ondo-security-philosophy](https://ondo.finance/blog/ondo-security-philosophy).

- *SAC admin:* the contract `CCD3RTQ4…` (the issuer account shows as 1 key). Its owner `GDJGIQ2C…` is 1 on-chain key.
- *Admin `grant_role(owner, UPGRADER_ROLE | CLAWBACK_ROLE, owner)`:* the simulation requires only `GDJGIQ2C…` (1 signer), so the owner can grant itself UPGRADER and CLAWBACK. Nobody holds UPGRADER or CLAWBACK today.

Reproduce: `node research/grant.mjs`, `npm run scan -- USDY`.
