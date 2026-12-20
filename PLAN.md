# Pinlock: plan

**Pinlock: your Soroban contract refuses to call a dependency, even a deep one, that changed since you reviewed it.** Pinlock Scan is the companion tool: it shows who can change a Stellar asset or contract, proven by simulation, and plans which dependencies to pin.

Built for Stellar Hacks: Full Orbit (DoraHacks / SDF). Open theme, $10k in XLM across 10 places, submissions due 2026-12-29 20:00 UTC. Design: `ARCHITECTURE.md`. Integration guide: `docs/INTEGRATE.md`.

---

## 1. The problem

**What people look at today.** For a Stellar asset, wallets and explorers show the issuer account: its signers, thresholds and flags. People read that as "who controls this asset."

**What actually controls it.** Every classic asset also has a Stellar Asset Contract (SAC). The SAC has its own `Admin`, which can mint, claw back and freeze (`set_authorized`). That admin can be moved away from the issuer to another contract with its own roles and keys. And a protocol that calls a contract (an oracle, a vault, a token) gets whatever that contract's code does today, including after an upgrade nobody reviewed.

What we read from mainnet on 2026-12-15 (around ledger 66,010,295, protocol 30). Every item can be re-checked with the scripts in `research/`:

- For **14 of the top 394 assets**, the SAC admin is a separate contract, not the issuer.
- **USDY (Ondo):** the owner is 1 on-chain key. Simulation shows it can grant itself `UPGRADER_ROLE` and `CLAWBACK_ROLE`. Nobody holds those roles today.

None of this is a bug report. These are trust models. Most of them are probably deliberate, and some are publicly documented. The problem is that they're hard to see, and in DeFi they're shared: a freeze or clawback against a pool or vault contract affects every depositor in it, including people who never chose that asset directly.

---

## 2. What is built

| Part | What it does | Where |
|---|---|---|
| **Pinlock Scan** (TypeScript, CLI + site) | Follows an asset to its SAC, admin contract and roles; simulates each sensitive call with recording auth to prove who must sign; counts on-chain keys. For a contract you integrate, plans the pins: dependency tree (direct and indirect), exact values, stored-pin comparison, and what pins can't see. | `packages/core`, `/scan`, `/pins` |
| **Pinlock library** (Rust, Soroban SDK 30) | Pins each dependency's Wasm hash (or a SAC's admin + admin code). `require` / `require_all` / `require_pinned` refuse in the same transaction when one changed. Re-pins go through governance and a fixed delay. | `contracts/pinlock`, `docs/INTEGRATE.md` |
| **Testnet proof** | vault-demo instances with real signed transactions: deposits refused on-chain with `#7007` after an oracle upgrade, and after an upgrade one level deeper (oracle unchanged, its source upgraded). `npm run verify:live` re-proves them by simulation. | `proofs/testnet.json`, `/demo` |

---

## 3. Who uses it (market fit)

| User | Their problem today | What they get |
|---|---|---|
| Protocols calling other contracts (vaults, lending pools, aggregators) | An upgraded oracle or token changes their behaviour with no review step | The library: refuse on change, re-pin after a notice period users can see |
| Wallets (Varial, Stellar Wallets Kit integrators) | They show issuer flags and signers, which can differ from who really controls the asset | A "who controls this" view from the Scan library |

---

## 4. What a judge sees in 60 seconds

1. Home page: the Vault → Oracle → Source diagram and three proof cards.
2. `/demo`: the testnet timeline; the refused deposit is a failed transaction with `Error(Contract, #7007)`, and no funds moved.
3. `/pins`: the deep-dependency vault's tree. The source is an indirect pin whose stored hash no longer matches; `check` refuses it.
4. `/scan`: any `CODE:ISSUER`, scanned live in the browser against mainnet RPC.
5. From a fresh clone: `npm ci && npm run verify` (offline, also in CI), then `npm run verify:live` to re-check the testnet proofs.

---

## 5. Score fit

- **Working product (30):** live site; testnet refusals as real failed transactions, re-provable at any time; live mainnet scans in the browser; CI running the offline checks.
- **Innovation (25):** on-chain dependency pinning for Soroban (`Address::executable()`, including SAC admin pins and CAP-0085 fleets), extended to indirect dependencies; powers proven by recording-auth simulation, not guessed from function names. Prior art (EVM `EXTCODEHASH`, Stellar Registry) is named in `research/NOVELTY.md`.
- **Market fit (25):** any Soroban protocol that calls contracts it doesn't control; the mainnet examples are real, dated and checkable. Developer feedback is logged in `research/FEEDBACK.md`.
- **Code quality (20):** a small library with a test per rule, including refusals and the deep-dependency case; typed TS with offline fixture tests; scripts that double as integration tests.

---

## 6. Honest limits

1. **Key custody is invisible on chain.** A 1-key account might be held in an HSM or behind a custodian's internal approvals. We always say "1 on-chain key," never "insecure," and note when a setup may be by design.
2. **Pins protect new calls, not funds already held.** An asset admin can still freeze or claw back what a contract holds.
3. **Roles inside admin contracts and signers on admin accounts** change without a code or admin change. Pins can't see them; Scan shows them when you run it (re-run it to see changes).
4. **Dependency discovery reads instance storage only.** Contracts passed as call arguments, computed at runtime or stored elsewhere are missed; an address in storage may never be called (over-pinning costs gas). A middle contract with a setter can re-point without a code change; Scan flags `set_*`/`update_*`.
5. **Adapter coverage.** Scan proves powers for the admin patterns it has adapters for. Anything else is labelled "unproven", with no claim either way.

---

## 7. Remaining schedule

| Date | Work |
|---|---|
| Dec 21–22 | Done early (Dec 20): LICENSE, CI, `docs/INTEGRATE.md`, submission draft, FEEDBACK links, testnet TTLs extended. Open: review the submission draft. |
| Dec 23 | Decide on the re-point warning ("a middle contract's stored child address changed since the last scan"). |
| Dec 24 | Feature freeze. |
| Dec 26 | Disclosure reply deadline. Fold in replies, then turn on `NEXT_PUBLIC_SHOW_FINDINGS` and redeploy. |
| Dec 27–28 | Re-read mainnet numbers, demo video, fresh clone-and-run test, repo public (after the old-commit purge). |
| Dec 29 | Submit well before 20:00 UTC. |

---

### Progress (Dec 18–19)

- [x] Git history cleaned of private drafts (git-filter-repo) and pushed to the private GitHub repo `aditi3175/PinLock`.
- [x] Permanent testnet vault-demo `CBU5QYJL…BY5V` (`npm run deploy:testnet`, 11 txs, ledgers 6,320,034–6,320,044): pins its PLD token and oracle; the oracle was upgraded to v2 and never re-pinned. `npm run verify:live` re-proves `check(token)` ok, `check(oracle)` and `deposit` → `#7007 CodeChanged` by simulation, so the refusal stays provable after the RPC's ~7-day window.
- [x] Web app live at https://pinlock-peach.vercel.app, with `NEXT_PUBLIC_SHOW_FINDINGS` **off**: no issuer findings, no recorded issuer scans; scan tool (live), testnet demo and the testnet vault as the pins example.
- [x] `/pins`: stored pin (`get_pin`) next to the live value with a match/mismatch marker and the `check(dep)` result (testnet oracle: mismatch, `#7007`). Same in the CLI (`--pins`).
- [x] Site fixes: mainnet read-only footer only on `/scan`, testnet footer on `/demo` and `/pins`; Open starts a live scan when there is no snapshot; readable run dates on `/demo`.
- [x] `npm run deploy:site`: builds, deploys `apps/web/out` from a temp folder outside the repo, never writes a token into the repo.
- [x] README with the live URL. `npm run verify`: 137 tests pass (41 + 15 + 81).

### Progress (Dec 20)

- [x] **Deep dependencies (A → B → C)**, after feedback from tupui (The Aha Company, see `research/FEEDBACK.md`):
  - Library: pinned set (`MAX_PINS = 16`, `TooManyPins` 7013); `require_pinned` checks every pin and fails closed when none are set; `require_all` checks a list. Unpinned dependencies stay in the set, so an instant unpin can't skip the delay.
  - Demo: immutable `relay` test contract; vault-demo `deposit` uses `require_pinned`. Tests cover the source upgrade (refused #7007 while the oracle's own pin still matches), re-pin after the delay, unpin, the cap, and the gap when only the direct dependency is pinned.
- [x] Second permanent testnet vault `CALCXELE…2PP5` (`npm run deploy:testnet:deep`): vault → immutable relay oracle → upgradeable source.
  - The source was upgraded after pinning. `check(oracle)` stays ok; a pre-signed deposit was refused on-chain with #7007, and no funds moved.
  - `npm run verify:live` re-proves all three vaults, including that the oracle now returns the source's v2 rate (105).
- [x] Cost measured on testnet: a 3-pin deposit declared a 2,197,678 CPU-instruction limit (of 100M) and was charged 825,710 stroops. The cap stays at 16 (ARCHITECTURE.md).
- [x] Scan `deptree`: follows contract addresses through instance storage, up to 4 levels and 32 contracts.
  - Records cycles and limits; marks unreadable contracts instead of failing; flags `set_*`/`update_*` re-pointers.
  - The pin plan marks each pin direct or indirect, with its path, and compares stored pins and `check` for indirect pins too. The CLI prints an indented tree.
- [x] Site redesign, live with the findings flag **off**:
  - logo and dark theme; colours mean one thing everywhere; short addresses with copy and explorer links;
  - home: hero diagram and proof cards;
  - `/pins`: dependency tree with inline status and the broken path in red;
  - `/demo`: timelines;
  - `/scan`: grouped table with badges and live progress.
  - Checked at 375 px and 1280 px.
- [x] README: deep dependencies and their limits (call arguments, runtime-computed addresses, non-instance storage, over-pinning, setter re-points).
- [x] Disclosure notes sent by the author on Dec 20, replies requested by Dec 26.
- [x] GitHub Support asked to purge an unreferenced pre-rewrite commit before the repo goes public.
- [x] Packaging:
  - Apache-2.0 `LICENSE` (copyright 2026 Aditi Gupta), linked from the README; license fields in every package.
  - GitHub Actions CI (`.github/workflows/verify.yml`) on every push and PR: no-CRLF check, `npm ci`, `npm run verify` and a vault-demo Wasm build (stellar-cli 30.1.0) on ubuntu-latest. Passing.
- [x] `docs/INTEGRATE.md`: how a protocol adds Pinlock, using vault-demo as the worked example (dependency, init, pinning, guards, re-pins, error codes 7001–7013, cost, limits).
- [x] Library fix: `require_pinned` now extends the pinned set's TTL when it reads it, so an idle month can't archive the set. A test fails without the fix. The testnet vaults still run the earlier code, which is fine for demos left in a refusing state.
- [x] PLAN.md rewritten around Pinlock; the Keyring/Tripwire material is now a short History section; stale claims removed.
- [x] `docs/SUBMISSION.md` drafted, not published. Placeholders: video, repo link, mainnet-findings paragraph.
- [x] `npm run verify`: 162 tests pass (53 + 19 + 90), locally and in CI.
- [x] Testnet entry lifetimes: `npm run extend:ttl` extended all 26 entries the permanent demos read to testnet's maximum; the earliest expires around 2027-06-18 (ARCHITECTURE.md). CI badge on the README.
- [x] `research/FEEDBACK.md` corrected: all four Aha Company messages (Dec 19, 00:56–02:57 IST) are from tupui, each with its exact quote, Discord link and follow-up; the quote permission (02:58 IST) covers all of them. NOVELTY.md and the submission draft quote tupui exactly.
- [x] Disclosures: one recipient has acknowledged and escalated internally (Dec 20); waiting on the others. Deadline Dec 26 (details kept privately).

**Open:**

- [ ] Dec 23: decide whether to build the off-chain warning "a middle contract's stored child address changed since the last scan".
- [ ] After Dec 26: fold in replies, then `NEXT_PUBLIC_SHOW_FINDINGS=true npm run deploy:site`.
- [ ] Dec 27, with the final replay: redeploy the deep-dependency vault on the fixed library (ask before sending txs), re-run `extend:ttl`, then update `proofs/testnet.json` and the site.
- [ ] Before the repo goes public: confirm GitHub has purged the old commit (or recreate the repo).
- [ ] Before submitting: fill the placeholders in `docs/SUBMISSION.md` and re-read its numbers.
- [ ] Before Dec 29: make the repo public, demo video, fresh clone-and-run test, submit.

---

## Claims to verify before submission

- [x] Whether a Soroban contract can read another contract's Wasm hash. **Confirmed on testnet Dec 17**: `Address::executable()` returns the hash, sees a direct upgrade and a CAP-0085 fleet re-point, and a pinned check refuses with Error #3. See `spikes/executable/RESULTS.md`.
- [x] USDY minter contract `CAJ4WISN…`: `pause` **proven** with `GDY56PE5…` alone (holds `PAUSER_ROLE`), 1 on-chain key (Dec 18, ledger 66,066,722).
- [ ] Vault balance and share: re-read Dec 18 (77.48M, ~81% of ~95.5M, ledger 66,066,735); re-read again close to submission, since balances move.
- [ ] "14 of the top 394 assets": the top list is stellar.expert's rating order on 2026-12-15; re-run and state the date.
- [ ] Ledger close time (~5 s) and wallet names (Varial, formerly Freighter) against current Stellar docs.


---

## History

The first plan (Dec 15–16) was **Keyring + Tripwire**. Keyring became Pinlock Scan. Tripwire was an on-chain watcher: it hashed an admin contract's public getters, and a keeper polled `check()` every ledger; after a change, anyone could call `exit()` to move a user's pre-approved allowance to a fixed safe address (no swap route, to avoid panic slippage), with an optional keeper bounty paid only on a real trip.

It was dropped on Dec 17 for the Pinlock library (briefly named Ward) because:
- without a timelock, a role can be granted and used in consecutive ledgers, so Tripwire gave about one ledger (~5 s) of warning, or none;
- it needed a funded keeper polling every ledger;
- the Dec 17 testnet spike showed a contract can read another contract's code hash (`Address::executable()`), so a protocol can refuse a changed dependency in the same transaction instead of reacting afterwards.

The "warning window" column, the `npx keyring` CLI package and the testnet mocks of the USDY and asset B patterns were not built.
