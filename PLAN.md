# Pinlock: plan

**Pinlock: your Soroban contract refuses to call a dependency, even a deep one, that changed since you reviewed it.** Pinlock Scan is the companion tool: it shows who can change a Stellar asset or contract, proven by simulation, and plans which dependencies to pin.

Built for Stellar Hacks: Full Orbit (DoraHacks / SDF). Submissions due 2026-12-29 20:00 UTC. Design: `ARCHITECTURE.md`. Integration guide: `docs/INTEGRATE.md`. Every claim and its evidence: `docs/CLAIMS.md` (`npm run verify:claims`).

Status (2026-12-21): built, tested and proven on testnet. Features are frozen from 2026-12-25; after that only fixes and docs.

---

## 1. The problem

**What people look at today.** For a Stellar asset, wallets and explorers show the issuer account: its signers, thresholds and flags. People read that as "who controls this asset."

**What actually controls it.** Every classic asset also has a Stellar Asset Contract (SAC). The SAC has its own `Admin`, which can mint, claw back and freeze (`set_authorized`). That admin can be moved away from the issuer to another contract with its own roles and keys. And a protocol that calls a contract (an oracle, a vault, a token) gets whatever that contract's code does today, including after an upgrade nobody reviewed.

What we read from mainnet on 2026-12-15 (around ledger 66,010,295, protocol 30), with re-reads on Dec 18. Details and how to re-check each item: `research/FINDINGS.md`.

- Of the top 394 assets by stellar.expert rating, 152 had a deployed SAC, and for **14** of those the SAC admin is a contract, not the issuer.
- **USDY (Ondo):** the owner is 1 on-chain key. Simulation shows it can grant itself `UPGRADER_ROLE` and `CLAWBACK_ROLE`. Nobody holds those roles today.

These are trust models, not bug reports. Most are probably deliberate, and some are publicly documented. On-chain key counts don't show off-chain controls: how a key is held, internal approvals, monitoring and policies aren't visible on-chain. For USDY, Ondo notes that on-chain permissions don't capture its full set of security controls and authorization processes; see Ondo's [Security Philosophy](https://ondo.finance/blog/ondo-security-philosophy).

The problem is that these models are hard to see, and in DeFi they're shared: a freeze or clawback against a pool or vault contract affects every depositor in it, including people who never chose that asset directly.

---

## 2. What is built

| Part | What it does | Where |
|---|---|---|
| **Pinlock library** (Rust, Soroban SDK 30) | Pins each dependency's Wasm hash (or a SAC's admin + admin code). `require` / `require_all` / `require_pinned` refuse in the same transaction when one changed, including deep (indirect) dependencies. Re-pins go through governance and a fixed delay. Warn mode per pin (let the call through, emit `PinlockMismatch`). Pin by Stellar Registry name and version. | `contracts/pinlock`, `docs/INTEGRATE.md` |
| **Pinlock Scan** (TypeScript, CLI + site) | Follows an asset to its SAC, admin contract and roles; simulates each sensitive call with recording auth to prove who must sign; counts on-chain keys. For a contract you integrate, plans the pins: dependency tree (direct and indirect, up to 4 levels), exact values, stored-pin comparison, and what pins can't see. | `packages/core`, `/scan`, `/pins` |
| **Pinlock check** (GitHub Action) | Compares a contract's pin plan with a committed baseline and fails with a diff when a dependency changed. Proven by one passing and one failing run against a testnet vault. | `.github/actions/pinlock-check` |
| **Testnet proof** | Five permanent vault-demo instances with real signed transactions: deposits refused on-chain with `#7007` after an oracle upgrade and after an upgrade one level deeper; warn mode; pin by name. `npm run verify:live` re-proves them by simulation. | `proofs/testnet.json`, `/demo` |
| **Real-protocol integration** | Fork of Blend v2 at `0bf9b74d22`: SDK bump (contract logic unchanged; 481/481 tests pass) + Pinlock integration (+92 lines in the pool, +197 lines of new tests; the same 481 pass, plus 4 new: 485/485). Not deployed; Blend does not use or endorse Pinlock. | `integrations/blend-v2` |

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

1. Home page: the Vault → Oracle → Source diagram, four key numbers with links to their evidence, and short cards.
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
- **Code quality (20):** a small library with a test per rule (87 tests), the vault demo (24) and Scan (100) on offline fixtures; a claims ledger checked by `npm run verify`.

---

## 6. Honest limits

1. **Key custody is invisible on chain.** A 1-key account might be held in an HSM or behind a custodian's internal approvals. On-chain key counts don't show off-chain controls. We always say "1 on-chain key," never "insecure," and note when a setup may be by design.
2. **Pins protect new calls, not funds already held.** An asset admin can still freeze or claw back what a contract holds.
3. **Roles inside admin contracts and signers on admin accounts** change without a code or admin change. Pins can't see them; Scan shows them when you run it (re-run it to see changes).
4. **Dependency discovery reads instance storage only.** Contracts passed as call arguments, computed at runtime or stored elsewhere are missed; an address in storage may never be called (over-pinning costs gas). A middle contract with a setter can re-point without a code change; Scan flags `set_*`/`update_*`.
5. **Adapter coverage.** Scan proves powers for the admin patterns it has adapters for. Anything else is labelled "unproven", with no claim either way.

---

## 7. Remaining before submission

| Date | Work |
|---|---|
| Dec 25 | Feature freeze. |
| Dec 26 | Disclosure reply deadline: fold in replies, then decide on publishing the mainnet findings on the site. |
| Dec 27–28 | Re-read the mainnet numbers above (balances move) and re-run the top-asset scan; demo video; fresh clone-and-run test; repo public. |
| Dec 29 | Submit well before 20:00 UTC. |

---

## History

The first plan (Dec 15–16) was an off-chain risk report plus an on-chain watcher that reacted after an admin change. The watcher was dropped on Dec 17: without a timelock it gave about one ledger of warning, and it needed a funded keeper polling every ledger. The same day, a testnet spike showed a contract can read another contract's code hash (`Address::executable()`, `spikes/executable/RESULTS.md`), so a protocol can refuse a changed dependency in the same transaction instead. The risk report became Pinlock Scan; the library became Pinlock. Day-by-day progress is in the git log.
