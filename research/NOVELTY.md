# Novelty check

Checked 2026-12-18. Research only, no code. Each item says what was checked and how, and what's still open.

## 1. OpenZeppelin Stellar contracts

**Checked:** a shallow clone of https://github.com/OpenZeppelin/stellar-contracts at commit `c7e9cc84` (2026-12-17). I grepped for `executable(`, `Executable::`, `get_address_executable`, `wasm_hash`/`code_hash` and pin/allowlist patterns. I also read the docs pages for [upgradeable](https://docs.openzeppelin.com/stellar-contracts/utils/upgradeable), [access control](https://docs.openzeppelin.com/stellar-contracts/access/access-control), and the [SAC admin wrapper](https://docs.openzeppelin.com/stellar-contracts/tokens/fungible/sac-admin-wrapper) / [generic](https://docs.openzeppelin.com/stellar-contracts/tokens/fungible/sac-admin-generic).

**Found:**
- **Upgrades:** an `Upgradeable` / `UpgradeableMigratable` module for upgrading *your own* contract. The new Wasm hash is passed in, and authorization is up to the developer.
- **Access control:** AccessControl, Ownable, and a governor/timelock package.
- **SAC admin contracts:** contracts that *act as* a SAC's admin. These are ways to build an admin, not ways to see one.
- **`ContractExecutable` matches in `packages/accounts/src/policies`:** these describe what a smart account is allowed to *deploy* (`CreateContract` contexts). They don't check a dependency you call.

**Not found:** no library that reads another contract's current executable (`Address::executable()`) before calling it, and no pin/allowlist of dependency code hashes or SAC admins.

**Conclusion:** no overlap with the Pinlock library. Pinlock fits *alongside* OZ: a protocol using OZ AccessControl plus the OZ timelock as Pinlock governance meets the integrator caveat in ARCHITECTURE.md.

## 2. Explorers (stellar.expert and others)

**Checked:** https://stellar.expert/explorer/public/contract/CCW67TSZ… (asset G SAC) and the asset G asset page.
- The pages are rendered client-side. A plain fetch returns only the page title.
- The public API (`api.stellar.expert/explorer/public/contract/…` and `/asset/…`) returned **HTTP 402 Payment Required** on 2026-12-18.

**Not verified.** I couldn't confirm whether stellar.expert shows a SAC's current admin, or the roles inside an admin contract. **Manual check needed** (open the two URLs in a browser and note what's shown under the contract/asset). Until then, the pitch must **not** say "no explorer shows this".

**Background (protocol docs):** a SAC's admin defaults to the issuer and can be set to a contract ([Stellar docs: SAC](https://developers.stellar.org/docs/tokens/stellar-asset-contract), [custom SAC admin](https://developers.stellar.org/docs/build/guides/tokens/custom-sac-admin)). An explorer could show the admin *address*. Following that admin contract's role storage, simulating who must sign, and counting keys is the part we found nowhere.

## 3. Risk tooling and wallets

- **Blend:** the docs describe per-pool asset risk parameters (caps, collateral factors) and tell users to assess smart-contract and counterparty risk themselves ([Blend FAQ](https://docs.blend.capital/users/general-faq)). We found no Blend page or dashboard that shows who can freeze, mint or claw back a pool asset.
- **Wallets (Freighter, LOBSTR):** both run Blockaid transaction checks ([Blockaid](https://blockaid.io/blog/stellar-bolsters-ecosystem-wide-security-with-blockaid)). We found no documentation that either shows a SAC admin or who can freeze/mint/claw back an asset. Issuer flags (revocable, clawback) are visible on-chain and in some UIs. **Not verified in the apps themselves.**
- **Other tooling:**
  - [Webacy](https://docs.webacy.com/reference/stellar) tags *addresses* that have performed clawbacks: past behaviour, not present powers.
  - [Scout (CoinFabrik)](https://coinfabrik.github.io/scout-soroban/docs/vulnerabilities/unprotected-update-current-contract-wasm) is a static analyzer that flags *unprotected* upgrade functions in source code. It doesn't resolve live mainnet holders or count keys.

**Conclusion:** we found no tool that, for a live Stellar asset, follows SAC admin → admin contract → role holders, proves each power by simulation, and counts the keys behind each signer. That's a search result, not proof that nothing exists. Word it as "we found no …".

## 4. EVM prior art

**EVM has a known pattern for this.** `EXTCODEHASH` ([EIP-1052](https://github.com/ethereum/EIPs/blob/fde32dfd6b24bac7bfabf6c1ebe3f5a603d5ff4c/EIPS/eip-1052.md)) lets a contract read another contract's code hash. Allowlisting or blocking by code hash is a documented pattern, and its pitfalls are documented too ([EVM threat models: EXTCODEHASH](https://evm-threat-models.pages.dev/OpCodes-Threat-Models/0x3F-EXTCODEHASH); a hash-check "safety checker" appears in the [Optimism 2021 audit](https://diligence.consensys.io/audits/2021/03/optimism-safetychecker/optimism-audit-2021-03.pdf)).

**The main EVM weakness is proxies.** An upgrade behind a proxy doesn't change the proxy's hash, so a pin must read the implementation slot (EIP-1967) and hash that instead. And identical minimal proxies share one hash.

**Soroban is different in three ways Pinlock handles:**
1. **In-place upgrades:** an upgrade replaces the contract's executable in place, so `Address::executable()` sees it directly. No proxy slot to chase.
2. **CAP-0085 fleets:** contracts that point at a shared external reference resolve to the current hash. The testnet spike showed a fleet re-point is visible.
3. **SACs:** they never change code, so a hash pin is useless for them. Pinlock pins the SAC *admin* address plus that admin's code instead. EVM has no equivalent built-in asset contract.

Pinlock also adds a governed, fixed-delay re-pin (proactive and reactive paths) and an unpin marker, rather than a static allowlist.

## 5. Pitch wording

**Safe to use:**

**Don't say:**
- "first ever" / "nobody does this"
- "no explorer/wallet shows this": not verified (section 2)
- "insecure" about any issuer

Say "1 on-chain key" and "may be by design".

**Still open before the pitch is final:**
