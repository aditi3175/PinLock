> **Superseded 2026-12-17:** the project is now **Pinlock**. Keyring below is now **Pinlock Scan**; Tripwire is replaced by the on-chain **Pinlock library** (briefly called Ward). See `ARCHITECTURE.md` for the locked design and day plan. Keyring sections, findings and the verification checklist below still apply. Tripwire sections are kept for history only.

# Keyring + Tripwire

**Keyring shows who can freeze, mint, claw back, upgrade or move a Stellar asset, and proves it by simulation. Tripwire watches for staged permission changes and lets you move your funds to a safe address when one happens.**

Built for Stellar Hacks: Full Orbit (DoraHacks / SDF). Open theme, $10k in XLM across 10 places, submissions Dec 14–29, 2026.

## The 10-second pitch

> On Stellar, the account a wallet shows as an asset's issuer is often not the account that controls it. Keyring follows the real chain of control for any asset or contract, simulates the sensitive calls against mainnet, and tells you how many on-chain keys each power takes and how much warning you'd get. Tripwire alerts you when that control changes, and gives you a one-click exit to your own safe address.

---

## 1. The problem

**What people look at today.** For a Stellar asset, wallets and explorers show the issuer account: its signers, thresholds and flags. People read that as "who controls this asset."

**What actually controls it.** Every classic asset also has a Stellar Asset Contract (SAC). The SAC has its own `Admin`, which can mint, claw back and freeze (`set_authorized`). That admin can be moved away from the issuer to another contract with its own roles and keys.

What we read from mainnet on 2026-12-15 (around ledger 66,010,295, protocol 30). Every item can be re-checked with the scripts in `research/`:

- For **14 of the top 394 assets**, the SAC admin is a separate contract, not the issuer.
- **USDY (Ondo):** the owner is 1 on-chain key. Simulation shows it can grant itself `UPGRADER_ROLE` and `CLAWBACK_ROLE`. Nobody holds those roles today.

None of this is a bug report. These are trust models. Most of them are probably deliberate, and some are publicly documented. The problem is that they're hard to see, and in DeFi they're shared: a freeze or clawback against a pool or vault contract affects every depositor in it, including people who never chose that asset directly.

---

## 2. The product

### Part 1: Keyring (about 70% of the effort; reads mainnet)

Paste an asset, contract or account. Keyring builds the chain of control:

```
asset A
 ├─ Issuer account GDQE7…                         1 on-chain key
 ├─ SAC CCCRWH…  →  admin contract CAKBVG…
 │    ├─ mint (3 supply controllers)               2 single-key accounts + 1 contract
 │    └─ clawback / freeze                         through admin contract
 └─ Largest holder: asset B vault CDUUKP… (77.48M, ~81%)
      warning window: none found
```

For each power (freeze, claw back, mint, upgrade, move funds), Keyring reports:
- **Keys needed:** the minimum number of on-chain keys that can use the power.
- **Warning window:** whether a timelock or two-step process sits in front of it: *none*, *~1 ledger* (staged but not delayed), or *N hours* (a real timelock, such as a commit-then-apply upgrade with a deadline).

**How it proves powers.** Keyring doesn't guess from function names. It builds the sensitive call (for example `upgrade`, `clawback`, `deposit_to_subaccount`) with a candidate role holder and runs `simulateTransaction`. Recording-mode auth returns the addresses that `require_auth`. Keyring resolves each address: for a `G…` account it reads signers and thresholds from Horizon, and for a `C…` contract it follows that contract's own owner or roles. A call from an unrelated account is simulated too, to show it gets rejected. Nothing is signed or submitted.

**Deliverables**
- Web app: paste-and-scan, and a first screen with live mainnet findings, the ledger they were read at, and a **re-check** button.
- CLI: `npx keyring <asset|contract|account>`.
- TypeScript library that wallets and dashboards can embed.
- `npm run verify`: re-reads every claim in the README from mainnet. It exits 0 if they all hold, or names the one that doesn't.
- Only public Horizon and Soroban RPC are used. No backend, no API keys. (stellar.expert's asset and holder endpoints now return HTTP 402, so we don't depend on them.)

### Part 2: Tripwire (about 30% of the effort; testnet)

Tripwire is **watch + alert + one-click exit to a safe address**. It protects against **staged or timelocked** changes only. Without a timelock, a malicious owner can grant a role in one ledger and use it in the next (about 5 seconds), and a two-step ownership transfer can also land in consecutive ledgers. **With no timelock you get about one ledger of warning.** Keyring shows that warning window for each asset, so users know when Tripwire can help and when it can't.

How it works:

1. **Watch.** Anyone registers a watch on an admin contract. Tripwire calls its public read functions (`owner()`, `pending_owner()`, role member counts and members, `get_admin()`) and stores a hash of the results: the permission fingerprint.
2. **Guard.** A user registers a guard: token, amount cap, and a fixed safe address. The user also gives Tripwire a token allowance (`approve`) for that amount. **The funds stay in the user's own account.** Tripwire never holds them.
3. **Check.** `check(watch_id)` re-reads the getters and compares the fingerprint. Anyone can call it. It's pull-based, so someone has to call it every ledger and pay the fee. For the demo, our own keeper script does this.
4. **Alert.** When the fingerprint changes, the watch is marked tripped, an event is emitted, and the web app and keeper show an alert.
5. **Exit.** After a trip, `exit(guard_id)` moves the guarded amount with `transfer_from` to the safe address set at registration. Anyone can call it, and the destination is fixed, so a caller can't redirect funds. The user can also `withdraw` (cancel the guard) at any time.

No swap route. Exiting into another asset during a panic invites slippage and sandwiching, so the only exit is "send to my safe address."

**Contract surface**
- `watch(target, getters) -> watch_id`
- `guard(user, token, cap, safe_address, watch_id) -> guard_id` (the user signs; they `approve` separately)
- `check(watch_id) -> bool` (anyone; trips only if the fingerprint actually changed)
- `exit(guard_id)` (anyone, only once tripped; destination fixed)
- `withdraw(guard_id)` (the user only)

**Stretch goal, not core: keeper bounty.** Guards can put a small XLM bounty into the watch's pool when they register. The bounty is paid **only** by a `check()` that actually changes the fingerprint and trips the watch. A no-op `check()` pays nothing, so the pool can't be drained by spamming checks.

---

## 3. Who uses it (market fit)

| User | Their problem today | What they get |
|---|---|---|
| Wallets (Varial, Stellar Wallets Kit integrators) | They show issuer flags and signers, which can differ from who really controls the asset | A "who controls this" panel from the TS library |
| Ordinary holders | "Can someone freeze or take this?" has no plain answer | One line: "freeze: 1 on-chain key, no warning window" |

---

## 4. Architecture

```
keyring/
├─ packages/core          TypeScript
│   ├─ resolve.ts         asset → SAC → admin → roles → keys (follows C… owners recursively)
│   ├─ adapters/          asset G-style roles, OpenZeppelin AccessControl/Ownable,
│   ├─ prove.ts           builds sensitive calls, simulates, reads recording-mode auth
│   ├─ keys.ts            Horizon signers + thresholds → keys needed (multisig aware)
│   └─ window.ts          timelock / two-step detection → warning window
├─ apps/web               Next.js: scan page, findings page, Tripwire demo
├─ apps/cli               npx keyring …
├─ contracts/tripwire     Soroban (Rust): watch, guard, check, exit, withdraw
├─ contracts/mocks        testnet copies of the patterns: USDY-style roles, asset B-style vault
├─ keeper/                script that calls check() every ledger on testnet and raises alerts
└─ verify/                npm run verify: mainnet claims + testnet proof transactions
```

Keyring only reads mainnet. Tripwire runs on testnet against our own mocks of the real admin patterns. We never call anyone's live contracts with a signed transaction.

---

## 5. What a judge sees in 60 seconds

1. Opens the live link. The first screen shows the current findings with the ledger they were read at. Pressing **re-check** reads them again live.
3. Looks at the warning-window column. Most powers say *none* or *~1 ledger*. The page says plainly what that means for Tripwire.
4. Opens the Tripwire demo on testnet: a guard on the USDY-style mock → **"owner grants itself CLAWBACK_ROLE"** → the keeper's `check()` trips → **exit** → the funds land at the safe address. Each step links to the transaction.
5. Refusal transactions: `exit()` before a trip, a `check()` with an unchanged fingerprint (no trip, no bounty), and a stranger calling `withdraw` are all rejected on chain.
6. Runs `npm run verify` from a fresh clone. It exits 0.

---

## 6. Score fit

- **Working product (30):** live mainnet data on the first screen with a re-check button; `npm run verify` from a clean clone; testnet proof transactions for both success and refusal.
- **Innovation (25):** proving each power by simulation (recording-mode auth resolved down to signer thresholds) instead of reading function names, and reporting a warning window per power. Tripwire is a small, honest add-on for staged changes. Novelty claims are limited to what the day-1 check confirms (see the open questions below).
- **Market fit (25):** wallets, pool curators, vault managers and RWA holders all need the trust model of the assets they touch. The asset A and asset D examples are real, dated and checkable.
- **Code quality (20):** a small Rust contract with a test for every rule, including refusals; a typed TS library with one adapter per admin pattern; a verify script that doubles as an integration test.

---

## 7. Honest limits

1. **Key custody is invisible on chain.** A 1-key account might be held in an HSM or behind a custodian's internal approvals. We always say "1 on-chain key," never "insecure." Where a setup is by design or publicly disclosed, we say so.
2. **About one ledger of warning without a timelock.** Tripwire catches staged changes. If a role can be granted and used in consecutive ledgers, the warning is ~1 ledger (~5 s), and if one key already holds the power, there's no warning at all. Keyring labels each case.
3. **check() costs fees and has to be polled.** Someone has to call it every ledger. For the demo that's our keeper. In production it's the user's own keeper or an optional bounty-funded one.
4. **Freezes still apply.** Because Tripwire uses allowances, funds stay in each user's account, so there's no single Tripwire balance to freeze. An issuer can still freeze a user's own account, or the safe address. Tripwire can't fix that, and that part is unsolved.
5. **Upgrade detection on chain is confirmed (testnet, Dec 17).** A contract can read another contract's current Wasm hash with `Address::executable()`, including CAP-0085 fleet contracts (it returns the resolved hash). Built-in asset contracts (SACs) only report `StellarAsset`: their code never changes, so changes there must be tracked through the admin address instead.
6. **Adapter coverage.** Keyring proves powers for the admin patterns it has adapters for. Anything else falls back to reading the contract spec and is labelled "unproven."

---

## 8. Plan (Dec 16–29)

| Date | Work |
|---|---|
| Dec 16 | Confirm whether a contract can read another contract's code hash. Check existing tools for overlap (stellar.expert, OpenZeppelin Stellar tooling, Blend risk dashboards, wallets). Start the Keyring resolver. |
| Dec 16–19 | Keyring core: resolver, adapters, simulation prover, warning-window detection, `verify` script. |
| Dec 19–20 | Send short notes to asset A, asset B and Ondo with what Keyring will show, and invite corrections. |
| Dec 20–22 | Tripwire minimal contract (watch, guard, check, exit to safe address, withdraw) with tests for every rule including refusals; testnet mocks of the USDY-style roles and asset B-style vault; simple keeper script. |
| Dec 23–25 | Web app (scan page, findings page, Tripwire demo); deploy; record proof transactions. |
| Dec 26–28 | README with judge table, demo video, fresh clone-and-run test. |
| Dec 29 | Submit well before 20:00 UTC. |

**Scope cut:** Keyring plus `verify` is a complete submission by itself. If time runs short, Tripwire drops to watch + alert, with no exit.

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
- [x] `npm run verify`: 161 tests pass (52 + 19 + 90).
- [ ] Dec 23: decide whether to build the off-chain warning "a middle contract's stored child address changed since the last scan".
- [ ] After Dec 26: fold in replies, then `NEXT_PUBLIC_SHOW_FINDINGS=true npm run deploy:site`.
- [ ] Before the repo goes public: confirm GitHub has purged the old commit (or recreate the repo).
- [ ] Before Dec 29: make the repo public, demo video, fresh clone-and-run test, submit.

---

## Claims still to verify before submission

- [x] Whether a Soroban contract can read another contract's Wasm hash. **Confirmed on testnet Dec 17**: `Address::executable()` returns the hash, sees a direct upgrade and a CAP-0085 fleet re-point, and a pinned check refuses with Error #3. See `spikes/executable/RESULTS.md`.
- [x] USDY minter contract `CAJ4WISN…`: `pause` **proven** with `GDY56PE5…` alone (holds `PAUSER_ROLE`), 1 on-chain key (Dec 18, ledger 66,066,722).
- [ ] Vault balance and share: re-read Dec 18 (77.48M, ~81% of ~95.5M, ledger 66,066,735); re-read again close to submission, since balances move.
- [ ] "14 of the top 394 assets": the top list is stellar.expert's rating order on 2026-12-15; re-run and state the date.
- [ ] Allowance exit: confirm `transfer_from` with a contract as spender works on SAC tokens, and how allowance expiry (`live_until_ledger`) is renewed.
- [ ] Timelock examples for the warning-window column: confirm real delays (for example commit-then-apply upgrades) from contract state, not function names.
- [ ] Ledger close time (~5 s) and wallet names (Varial, formerly Freighter) against current Stellar docs.
