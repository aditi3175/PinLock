# Pinlock: plan

**Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review.** Pinlock Scan is the companion tool: it shows who can change a Stellar asset or contract, proven by simulation, and plans which dependencies to pin.

Built for Stellar Hacks: Full Orbit (DoraHacks / SDF). Submissions due 2026-12-29 20:00 UTC. Design: `ARCHITECTURE.md`. Integration guide: `docs/INTEGRATE.md`. Every claim and its evidence: `docs/CLAIMS.md` (`npm run verify:claims`).

Status (2026-12-27): built, tested and proven on testnet. Features frozen since 2026-12-25; since then only fixes and docs.

---

## 1. The problem

**What people look at today.** For a Stellar asset, wallets and explorers show the issuer account: its signers, thresholds and flags. People read that as "who controls this asset."

**What actually controls it.** Every classic asset also has a Stellar Asset Contract (SAC). The SAC has its own `Admin`, which can mint, claw back and freeze (`set_authorized`). That admin can be moved away from the issuer to another contract with its own roles and keys. And a protocol that calls a contract (an oracle, a vault, a token) gets whatever that contract's code does today, including after an upgrade nobody reviewed.

What we read from mainnet on 2026-12-15 (around ledger 66,010,295, protocol 30), with re-reads on Dec 18. Details and how to re-check each item: `research/FINDINGS.md`.

- Of the top 394 assets by stellar.expert rating, 152 had a deployed SAC, and for **14** of those the SAC admin is a contract, not the issuer.
- Mainnet scan results for named issuers are held until disclosure with that issuer is complete.
- **USDY (Ondo):** the owner is 1 on-chain key. Simulation shows it can grant itself `UPGRADER_ROLE` and `CLAWBACK_ROLE`. Nobody holds those roles today. Ondo's published Security Philosophy describes controls beyond on-chain permissions: [ondo.finance/blog/ondo-security-philosophy](https://ondo.finance/blog/ondo-security-philosophy).
- Of the other issuers' contracts we simulated in detail, 2 have a role where a single on-chain key can move funds or approve an upgrade (issuers not named; off-chain controls aren't visible on-chain). Per-issuer proofs are kept private until each issuer agrees to be named.

These are trust models, not bug reports. Most are probably deliberate, and some are publicly documented. On-chain key counts don't show off-chain controls: how a key is held, internal approvals, monitoring and policies aren't visible on-chain.

The problem is that these models are hard to see, and in DeFi they're shared: a freeze or clawback against a pool or vault contract affects every depositor in it, including people who never chose that asset directly.

---

## 2. What is built

| Part | What it does | Where |
|---|---|---|
| **Pinlock library** (Rust, Soroban SDK 30) | Pins each dependency's Wasm hash (or a SAC's admin + admin code). `require` / `require_all` / `require_pinned` refuse in the same transaction when one changed, including deep (indirect) dependencies. Re-pins go through governance and a fixed delay. Warn mode per pin (let the call through, emit `PinlockMismatch`). Pin by Stellar Registry name and version. | `contracts/pinlock`, `docs/INTEGRATE.md` |
| **Pinlock Scan** (TypeScript, CLI + site) | Follows an asset to its SAC, admin contract and roles; simulates each sensitive call with recording auth to prove who must sign; counts on-chain keys. For a contract you integrate, plans the pins: dependency tree (direct and indirect, up to 4 levels), exact values, stored-pin comparison, and what pins can't see. | `packages/core`, `/scan`, `/pins` |
| **Pinlock check** (GitHub Action) | Compares a contract's pin plan with a committed baseline and fails with a diff when a dependency changed. Proven on testnet twice, each by one passing and one failing run: after an oracle upgrade and SAC admin move, and after a relay re-pointed to another source with no code change. | `.github/actions/pinlock-check` |
| **Testnet proof** | Six vault-demo instances with real signed transactions: deposits refused on-chain with `#7007` after an oracle upgrade and after an upgrade one level deeper; warn mode; pin by name; a re-point that on-chain pins let through and the baseline check caught. `npm run verify:live` re-proves them by simulation. | `proofs/testnet.json`, `/demo` |
| **Real-protocol integration** | Fork of Blend v2 at `0bf9b74d22`: SDK bump (contract logic unchanged; 481/481 tests pass) + Pinlock integration (+127 lines in the pool, +334 lines of new tests; 481 Blend tests unchanged + 7 new Pinlock tests; new risk refused, liquidations never halted). Not deployed; Blend does not use or endorse Pinlock. | `integrations/blend-v2` |

---

## 3. Who uses it (market fit)

| User | Their problem today | What they get |
|---|---|---|
| Protocols calling other contracts (vaults, lending pools, aggregators) | An upgraded oracle or token changes their behaviour with no review step | The library: refuse on change, re-pin after a notice period users can see; the GitHub Action to catch changes in CI |
| Wallets | They show issuer flags and signers, which can differ from who really controls the asset | A "who controls this" view from the Scan library |
| Lending-pool curators and vault managers | They list assets whose admin powers they can't easily see, and one freeze hits every depositor | A Scan report before listing; pins on what they call |
| Treasuries, fintechs and funds holding tokenized assets | Their risk teams need the trust model written down and checkable | A report they can re-run, with keys needed per power |

---

## 4. What a judge sees in 60 seconds

1. Home page: what Pinlock adds to a contract, the evidence (the deep-dependency vault's `#7007` refusal and the Blend fork), the three calls, and who it's for.
2. `/demo`: the testnet timeline; the refused deposit is a failed transaction with `Error(Contract, #7007)`, and no funds moved.
3. `/pins`: the deep-dependency vault's tree. The source is an indirect pin whose stored hash no longer matches; `check` refuses it.
4. `/scan`: any `CODE:ISSUER`, scanned live in the browser against mainnet RPC.
5. `/proof`: every public claim with its evidence and how to re-check it. `/docs`: the integration guide.
6. From a fresh clone: `npm ci && npm run verify` (offline, also in CI), then `npm run verify:live` to re-check the testnet proofs.

---

## 5. Score fit

- **Working product (30):** live site; testnet refusals as real failed transactions, re-provable at any time; live mainnet scans in the browser; a GitHub Action proven on testnet; CI running the offline checks.
- **Innovation (25):** on-chain dependency pinning for Soroban (`Address::executable()`, including SAC admin pins and CAP-0085 fleets), extended to indirect dependencies, warn mode and Registry names; powers proven by recording-auth simulation, not guessed from function names. Prior art (EVM `EXTCODEHASH`, Stellar Registry) is named in `research/NOVELTY.md`.
- **Market fit (25):** any Soroban protocol that calls contracts it doesn't control; integrated into a fork of a real lending protocol with its tests passing; the mainnet examples are dated and checkable. Developer feedback is logged in `research/FEEDBACK.md`.
- **Code quality (20):** a small library with a test per rule and a state-machine property test (91 tests), the vault demo (25) and Scan (114) on offline fixtures; a claims ledger in which every claim points to its evidence, checked by `npm run verify`.

---

## 6. Honest limits

1. **Key custody is invisible on chain.** A 1-key account might be held in an HSM or behind a custodian's internal approvals. On-chain key counts don't show off-chain controls. We always say "1 on-chain key," never "insecure," and note when a setup may be by design.
2. **Pins protect new calls, not funds already held.** An asset admin can still freeze or claw back what a contract holds.
3. **Roles inside admin contracts and signers on admin accounts** change without a code or admin change. Pins can't see them; Scan shows them when you run it (re-run it to see changes).
4. **Dependency discovery reads instance storage only.** Contracts passed as call arguments, computed at runtime or stored elsewhere are missed; an address in storage may never be called (over-pinning costs gas). A middle contract with a setter can re-point without a code change: on-chain pins don't see it; the baseline check (CLI or GitHub Action) catches it off-chain when it runs.
5. **Adapter coverage.** Scan proves powers for the admin patterns it has adapters for. Anything else is labelled "unproven", with no claim either way.

---

## 7. Remaining before submission

| Date | Work | Status |
|---|---|---|
| Dec 25 | Feature freeze. | done |
| Dec 26 | Decide which mainnet findings to publish. | done: USDY is published; other issuers stay unnamed |
| Dec 27–28 | Re-read the mainnet numbers above (balances move) and re-run the top-asset scan; demo video; fresh clone-and-run test; repo public. | in progress |
| Dec 29 | Submit well before 20:00 UTC. | |
