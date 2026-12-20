# Claims ledger

Every factual claim Pinlock makes in public (README, site, `docs/SUBMISSION.md`, `docs/INTEGRATE.md`, the video script) is listed here with its evidence and how to re-check it. **No claim without evidence:** if something can't be proven, it's removed or labelled "unproven".

`npm run verify:claims` checks every row mechanically (it is also part of `npm run verify`). `npm run verify:claims -- --live` additionally fetches each `url:`.

**Evidence tokens** (in the Evidence column, each in backticks):

| Token | Checked by `verify:claims` |
|---|---|
| `test:<crate>::<name>` | a `#[test] fn <name>` exists in `contracts/<crate>/src/test.rs` (`npm run verify` runs it) |
| `ts:<file>:<title>` | a test with that title exists in `packages/core/test/<file>` (`npm run verify` runs it) |
| `count:<suite>=<n>` | the suite has exactly `n` tests (`pinlock`, `vault-demo`: `#[test]` count; `scan`: passing tests reported by `node --test`) |
| `proof:<path>[=<value>]` | the path exists in `proofs/testnet.json` (and equals `value`) |
| `agg:<path>=<value>` | the path in `proofs/mainnet-pins.json` equals `value` |
| `calc:<name>=<value>` | a value recomputed from committed data equals `value` |
| `file:<path>` | the file exists |
| `grep:<path>:<text>` | the file contains `text` |
| `absent:<dir>:<text>` | no file under `dir` contains `text` |
| `npm:<script>` | the npm script exists |
| `commit:<sha>` | the commit exists in this repo (dates claims like "built the next day") |
| `url:<https://…>` | with `--live`: the page returns HTTP 200 (this repo's own GitHub pages are reported as pending while the repo is private) |
| `unproven` | the claim is labelled "unproven" wherever it appears |

Testnet transactions are re-checked by `npm run verify:live` (RPC `getTransaction`, Horizon fallback after the RPC's ~7-day window, and live simulation of the refusals). Explorer: `https://stellar.expert/explorer/testnet/tx/<hash>`.

---

## Library: what Pinlock does

| ID | Claim | Where | Evidence | Re-check |
|---|---|---|---|---|
| L1 | A guarded call refuses with `#7007 CodeChanged` when a pinned dependency's Wasm code changed. | README, site, SUBMISSION, INTEGRATE | `test:pinlock::r7_upgraded_wasm_refused` `test:pinlock::r7_guarded_call_panics_with_code_changed` `test:vault-demo::oracle_upgrade_refuses_deposit_and_moves_no_funds` | `npm run test:contracts` |
| L2 | The check runs in the same transaction as the call; a refused deposit moves no funds. | site, SUBMISSION, INTEGRATE | `test:vault-demo::oracle_upgrade_refuses_deposit_and_moves_no_funds` `proof:replay.steps[11].expected.outcome=failed` | `npm run test:contracts`; a failed tx has no effects |
| L3 | For an asset contract (SAC), Pinlock pins its admin address and the admin's code, and refuses with `#7008` / `#7009` when either changes. | README, site, SUBMISSION, INTEGRATE | `test:pinlock::pin_sac_stores_admin_and_admin_exec` `test:pinlock::r8_sac_admin_moved_to_new_address_refused` `test:pinlock::r8_sac_admin_handed_to_contract_with_same_code_refused` `test:pinlock::r9_sac_admin_contract_upgraded_refused` `test:vault-demo::token_admin_swap_refuses_deposit` `test:vault-demo::token_admin_code_upgrade_refuses_deposit` | `npm run test:contracts` |
| L4 | A SAC has no Wasm of its own (it is built into the network), so a code-hash pin can't see a change of its admin. | SUBMISSION | `test:pinlock::pin_sac_stores_admin_and_admin_exec` `url:https://developers.stellar.org/docs/tokens/stellar-asset-contract` | read the doc; the test shows `executable()` is `StellarAsset`, not Wasm |
| L5 | CAP-0085 fleet members are pinned by their resolved hash; a fleet re-point is refused. | SUBMISSION, INTEGRATE | `test:pinlock::r7_fleet_repoint_refused` | `npm run test:contracts` |
| L6 | Deep dependencies: with C pinned, a change of C is refused even though B (which the contract calls) is unchanged; pinning only B misses it. | README, site, SUBMISSION, INTEGRATE | `test:pinlock::deep_dependency_upgrade_refused_though_middle_code_unchanged` `test:pinlock::deep_dependency_only_middle_pinned_misses_the_change` `test:vault-demo::deep_source_upgrade_refuses_deposit_though_oracle_code_unchanged` `test:vault-demo::deep_without_indirect_pin_the_change_goes_through` | `npm run test:contracts` |
| L7 | `require_pinned` checks every pinned dependency and refuses when nothing is pinned (fails closed). | SUBMISSION, INTEGRATE | `test:pinlock::require_pinned_with_nothing_pinned_refused` `test:pinlock::require_pinned_before_init_refused` `test:pinlock::pinned_set_lists_pins_in_order` | `npm run test:contracts` |
| L8 | Re-pins need governance and the delay: proactive (`queue_repin`, no downtime if the upgrade lands after the eta) and reactive (`queue_observed`). | SUBMISSION, INTEGRATE | `test:pinlock::r5_proactive_repin_upgrade_after_delay_never_stops` `test:pinlock::r6_queued_but_delay_not_passed_refused` `test:pinlock::reactive_queue_observed_reopens_after_delay` `test:pinlock::queue_repin_requires_governance_auth` `test:vault-demo::proactive_repin_means_no_downtime` `test:vault-demo::reactive_repin_reopens_deposits_after_delay_with_new_rate` | `npm run test:contracts` |
| L9 | Unpin is immediate, but unpin-then-pin can't skip the delay. | SUBMISSION, INTEGRATE | `test:pinlock::unpin_then_calls_refused` `test:pinlock::unpin_then_pin_respects_delay` `test:pinlock::unpinned_dependency_stays_in_set_and_refuses` | `npm run test:contracts` |
| L10 | A dependency no longer called is retired through the same delay (`queue_retire`, then `retire`), which frees its slot; retire-then-pin can't skip the delay. | SUBMISSION, INTEGRATE | `test:pinlock::retire_after_delay_removes_from_set_and_require_pinned_passes` `test:pinlock::retire_before_delay_refused_and_dep_still_checked_meanwhile` `test:pinlock::retired_slot_is_reusable` `test:pinlock::retire_then_pin_cannot_skip_the_delay` `test:vault-demo::retiring_an_unused_dependency_reopens_deposits_after_delay` | `npm run test:contracts` |
| L11 | The delay must be at least one hour (`MIN_DELAY` = 3,600 s); `init` refuses less with `#7016`. | SUBMISSION, INTEGRATE | `grep:contracts/pinlock/src/lib.rs:pub const MIN_DELAY: u64 = 3_600;` `test:pinlock::init_with_delay_below_minimum_refused` `test:vault-demo::constructor_refuses_a_delay_below_the_minimum` | `npm run test:contracts` |
| L12 | Up to 16 pins (`MAX_PINS`); more is refused with `#7013`. | SUBMISSION, INTEGRATE | `grep:contracts/pinlock/src/lib.rs:pub const MAX_PINS: u32 = 16;` `test:pinlock::pin_cap_enforced_and_unpinned_still_count` | `npm run test:contracts` |
| L13 | Every governance function needs governance's signature; checks don't. | INTEGRATE | `test:pinlock::pin_requires_governance_auth` `test:pinlock::cancel_requires_governance_auth` `test:pinlock::unpin_requires_governance_auth` `test:pinlock::retire_requires_governance_auth` `test:pinlock::check_does_not_need_governance_auth` | `npm run test:contracts` |
| L14 | Pinlock's storage stays alive while used: config and pinned set extended on read, pins when written or when a check passes. | INTEGRATE | `test:pinlock::require_pinned_keeps_the_pinned_set_alive` `grep:contracts/pinlock/src/lib.rs:const TTL_EXTEND: u32 = 30 * 17_280;` | `npm run test:contracts` |
| L15 | Withdrawals stay open in vault-demo when a dependency changed. | SUBMISSION, INTEGRATE | `test:vault-demo::withdraw_still_works_after_dependency_changed` `proof:replay.steps[12].expected.outcome=success` `proof:persistent_deep.steps[15].expected.outcome=success` | `npm run test:contracts`; `npm run verify:live` |
| L16 | The error codes are 7001–7016; pin refuses accounts (`#7006`) and missing contracts (`#7005`). | INTEGRATE | `grep:contracts/pinlock/src/lib.rs:NotInitialized = 7001` `grep:contracts/pinlock/src/lib.rs:DelayTooShort = 7016` `test:pinlock::pin_account_refused` `test:pinlock::pin_missing_contract_refused` | read `contracts/pinlock/src/lib.rs` |
| L17 | Every governance state change and every promotion emits an event, so a queued change is visible during its delay. | INTEGRATE | `test:pinlock::every_state_change_emits_an_event` | `npm run test:contracts` |
| L18 | `pin` is immediate only for a never-pinned dependency: a second `pin` is refused (`#7004`), and an unpinned or retired one needs the delayed path (`#7012`). | INTEGRATE | `test:pinlock::pin_twice_refused` `test:pinlock::unpin_then_pin_respects_delay` `test:pinlock::retire_then_pin_cannot_skip_the_delay` | `npm run test:contracts` |
| L20 | Warn mode: a changed dependency lets the call through and emits `PinlockMismatch { dep, expected, observed }`; for code and SAC-admin changes. | INTEGRATE, ARCHITECTURE | `test:pinlock::warn_changed_code_lets_the_call_through_and_emits_mismatch` `test:pinlock::warn_covers_sac_admin_changes` `test:vault-demo::warn_mode_oracle_upgrade_lets_deposit_through_and_reports_it` | `npm run test:contracts` |
| L21 | Warn → enforce is immediate; enforce → warn goes through the delay and has no immediate path. | INTEGRATE, ARCHITECTURE | `test:pinlock::warn_to_enforce_is_immediate` `test:pinlock::enforce_to_warn_cannot_skip_the_delay` `test:pinlock::enforce_to_warn_has_no_immediate_path` `test:pinlock::set_enforce_cancels_a_queued_switch_to_warn` `test:vault-demo::switching_the_vault_oracle_to_warn_waits_for_the_delay` | `npm run test:contracts` |
| L22 | Enforce is the default; unpin and retire reset to enforce; warn doesn't cover unpinned or missing dependencies; mode changes need governance. | INTEGRATE | `test:pinlock::enforce_is_the_default_mode` `test:pinlock::warn_still_refuses_a_missing_or_unpinned_dependency` `test:pinlock::retire_resets_warn_to_enforce` `test:pinlock::mode_changes_require_governance_auth` `test:pinlock::queue_warn_on_unpinned_dependency_refused` `test:pinlock::warn_mode_survives_a_repin_and_promotes_normally` | `npm run test:contracts` |
| L19 | soroban-sdk 30 contracts are built with `stellar contract build` (stellar-cli 30). | INTEGRATE, README | `grep:.github/workflows/verify.yml:stellar/stellar-cli@v30.1.0` `grep:package.json:stellar contract build` | CI's "Build vault-demo Wasm" step |

## Cost

| ID | Claim | Where | Evidence | Re-check |
|---|---|---|---|---|
| K1 | Native `check_pinned` host work is about 141k CPU instructions for 1 pin, 392k for 4 and 1.59M for 16 (asserted within ±10%). | INTEGRATE, ARCHITECTURE | `test:pinlock::require_pinned_cost_by_number_of_pins` | `cargo test -p pinlock require_pinned_cost -- --nocapture` |
| K2 | A whole testnet deposit checking 3 pins declared a 2,197,678 CPU-instruction limit (of 100M) and was charged 825,710 stroops (0.0826 XLM). | README, SUBMISSION, INTEGRATE, ARCHITECTURE | `proof:persistent_deep.deposit_cost_3_pins.cpu_instructions_declared=2197678` `proof:persistent_deep.deposit_cost_3_pins.fee_charged_stroops=825710` `proof:persistent_deep.deposit_cost_3_pins.tx=d25e0113eaa968dff8e95d1d1d2d10cc9fead7d2acf284eff2e6e73f78220efd` | Horizon `fee_charged` for the tx; `scripts/deploy-deep.mjs` records both |

## Testnet proof

| ID | Claim | Where | Evidence | Re-check |
|---|---|---|---|---|
| T1 | On testnet, vault-demo pinned its token and oracle; after the oracle upgrade, the next deposit failed on-chain with `#7007`, read from the failed tx's own events. | README, site, SUBMISSION | `proof:replay.steps[8].expected.outcome=success` `proof:replay.steps[10].expected.outcome=success` `proof:replay.steps[11].expected.error.code=7007` `proof:replay.refusal.tx=160a247de112b18c6c1aab99ecf50b4c7f2dfdc568c51e105c14f5a54b96d284` | `npm run verify:live` |
| T2 | After governance re-pinned (`queue_observed`) and the delay passed, deposits went through again. | SUBMISSION, site | `proof:replay.steps[13].expected.outcome=success` `proof:replay.steps[14].expected.outcome=success` | `npm run verify:live` |
| T3 | Deep case on testnet: the oracle can't be upgraded and still passes its check; its source was upgraded; the deposit failed on-chain with `#7007`. | README, site, SUBMISSION | `proof:persistent_deep.steps[13].expected.outcome=success` `proof:persistent_deep.steps[14].expected.error.code=7007` `proof:persistent_deep.refusal.tx=e5e73ce091cc1775b754452ee6b413c2c7f827ded73b5a9474215e795715e79f` `proof:persistent_deep.live_checks[1].expected.outcome=success` `proof:persistent_deep.live_checks[2].expected.error.code=7007` | `npm run verify:live` |
| T4 | Two permanent vaults stay in their refusing state, so the refusals can be re-proven by simulation at any time, without tx history. | README, site, SUBMISSION | `proof:persistent.live_checks[2].expected.error.code=7007` `proof:persistent_deep.live_checks[3].expected.error.code=7007` `npm:verify:live` | `npm run verify:live` |
| T7 | On testnet, with the oracle in warn mode and upgraded, a deposit went through and its own events held exactly one `PinlockMismatch { oracle, Code(v1), Code(v2) }`; the enforced token stayed enforced. | SUBMISSION, INTEGRATE | `proof:warn.steps[12].expected.outcome=success` `proof:warn.steps[12].expected.mismatches[0].dep=CBUO2G6KCIRP2GYIFEWCFRAHBXOCN24XCEU4GRBIFLHV3ONLHJEDUUPE` `proof:warn.mismatch.tx=ffd72910aa85c5e9ed239335372f3a3c6c37a62f276c02d76c13ee9fe0d57cf1` `proof:warn.steps[10].expected.mismatches` | `npm run verify:live` (reads the tx's events from RPC within ~7 days; after that, the live check re-proves it by simulation) |
| T8 | On testnet, `set_enforce` took effect at once (a deposit signed before it failed on-chain with `#7007`), and after `queue_warn` a deposit was still refused during the delay. | SUBMISSION, INTEGRATE | `proof:warn.steps[13].expected.outcome=success` `proof:warn.steps[14].expected.error.code=7007` `proof:warn.steps[15].expected.outcome=success` `proof:warn.steps[16].expected.error.code=7007` | `npm run verify:live` |
| T9 | Once the queued switch is due, the warn vault's oracle is in warn mode again and a deposit goes through with `PinlockMismatch` (re-proven by simulation at any time). | INTEGRATE | `proof:warn.live_checks[1].expected.value=Warn` `proof:warn.live_checks[2].expected.mismatches[0].dep=CBUO2G6KCIRP2GYIFEWCFRAHBXOCN24XCEU4GRBIFLHV3ONLHJEDUUPE` `proof:warn.warn_eta` | `npm run verify:live` |
| T5 | The testnet entries the demos read (3 permanent vaults) are extended to about 2027-06-18. | ARCHITECTURE | `proof:ttl.earliest_expiry_estimate=2027-06-18` `proof:ttl.entries[37].what=warn: depositor balance` `npm:extend:ttl` | `npm run extend:ttl -- --dry-run`; ledger TTLs via RPC |
| T6 | The testnet demo uses throwaway keys funded by Friendbot; nothing touches mainnet. | site footer | `grep:scripts/testnet-lib.mjs:https://friendbot.stellar.org` `grep:scripts/testnet-lib.mjs:https://soroban-testnet.stellar.org` | read `scripts/testnet-lib.mjs` |

## Pinlock Scan

| ID | Claim | Where | Evidence | Re-check |
|---|---|---|---|---|
| S1 | Scan proves who must sign each sensitive call by simulation with recording auth; nothing is signed or sent. | README, site, SUBMISSION | `grep:packages/core/src/reader.ts:simulateTransaction` `absent:packages/core/src:sendTransaction` `ts:prove.test.ts:reports a failed upgrade simulation as not proven` | `npm run test:scan` |
| S2 | Rows Scan can't prove are labelled "unproven", with no claim either way. | SUBMISSION | `grep:packages/core/src/prove.ts:unproven` `ts:prove.test.ts:reports a failed upgrade simulation as not proven` | `npm run test:scan` |
| S3 | "1 on-chain key" means one signature reaches the account's medium threshold on-chain; it says nothing about custody. | README, SUBMISSION | `file:packages/core/test/keys.test.ts` `grep:packages/core/src/keys.ts:MEDIUM threshold` `url:https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization` | `npm run test:scan` |
| S4 | The pin plan follows contract addresses through instance storage up to 4 levels (32 contracts) and marks pins direct or indirect. | README, SUBMISSION | `grep:packages/core/src/deptree.ts:const maxDepth = opts.maxDepth ?? 4;` `file:packages/core/test/deptree.test.ts` | `npm run test:scan` |
| S5 | `/pins` and `--pins` show governance, the delay, queued re-pins / retires with their due time, and each pin's mode (enforce / warn / switch to warn queued). | site | `ts:pinplan.test.ts:decodes and prints each pin mode (enforce, warn, queued switch to warn)` `ts:pinplan.test.ts:prints governance, delay and each queued change with its due time` `ts:pinplan.test.ts:reads governance and delay from Pinlock storage when there is no config()` | `npm run test:scan`; `npm run scan -- --pins --testnet CALCXELELS46QW7LATCZJAZSTWKDHOXFYYGHY7VSHXKPWNS6YAX42PP5` |
| S6 | The site is static and scans run in the browser against public RPC: no backend, no API keys. | site, SUBMISSION | `grep:apps/web/next.config.mjs:output: 'export'` `file:apps/web/components/Loader.tsx` | `npm run web:build` produces `apps/web/out` only |
| S7 | Scan reads on demand; it doesn't monitor continuously ("re-run it to see changes"). | site, INTEGRATE, SUBMISSION | `grep:packages/core/src/roles.ts:re-run it to see changes` | — |

## Mainnet research

| ID | Claim | Where | Evidence | Re-check |
|---|---|---|---|---|
| M1 | Of the top 394 assets by stellar.expert rating on 2026-12-15, 152 had a deployed SAC, and for 14 of those the SAC admin was a contract, not the issuer. | SUBMISSION | `calc:sac_assets=394` `calc:sac_deployed=152` `calc:sac_admin_contract=14` `file:research/sac_admin.mjs` | `node research/sac_admin.mjs` (mainnet) re-reads `research/sac.json` |
| M2 | Read-only pin plans of 3 major Stellar DeFi protocols on mainnet (2026-12-20, ledgers 66,097,481–66,097,528): at least 45 dependency contracts; 35 of 44 pinnable (80%) are indirect; trees up to 4 levels; 18 Wasm and 26 SAC pins. | README, SUBMISSION | `agg:protocols=3` `agg:ledgers[0]=66097481` `agg:ledgers[1]=66097528` `agg:totals.contracts=45` `agg:totals.contractsIsLowerBound=true` `agg:totals.pins=44` `agg:totals.indirect=35` `agg:totals.indirectPercent=80` `agg:totals.maxDepth=4` `agg:totals.wasm=18` `agg:totals.sac=26` `file:scripts/aggregate-pins.mjs` | `npm run scan -- --pins --json <contract>` per protocol, then `node scripts/aggregate-pins.mjs <plans…>`; contract ids withheld |
| M3 | In those trees, the only 2 Wasm dependencies with an upgrade-style function (by name; who can call it not checked) are both indirect. | README, SUBMISSION | `agg:totals.wasmWithUpgradeFn=2` `agg:totals.wasmWithUpgradeFnIndirect=2` | as M2 |
| M4 | 6 middle contracts in those trees have `set_*`/`update_*` functions that may re-point them without a code change. | SUBMISSION | `agg:totals.setterContracts=6` | as M2 |

## Process, feedback and prior art

| ID | Claim | Where | Evidence | Re-check |
|---|---|---|---|---|
| P1 | The same checks as `npm run verify` run in CI on every push and pull request. | SUBMISSION, README badge | `file:.github/workflows/verify.yml` `grep:.github/workflows/verify.yml:npm run verify` `url:https://github.com/aditi3175/PinLock/actions/workflows/verify.yml` | GitHub Actions run history |
| P2 | Test counts: library 76, vault-demo 24, Scan 96. | SUBMISSION | `count:pinlock=76` `count:vault-demo=24` `count:scan=96` | `npm run verify` |
| P3 | tupui (The Aha Company) raised the deep-dependency case on 2026-12-19, quoted with permission; it was built the next day. | SUBMISSION | `grep:research/FEEDBACK.md:1583596649215955076` `grep:research/FEEDBACK.md:Sure, thanks for asking` `commit:fdb0643` | the Discord link in `research/FEEDBACK.md`; `git show -s fdb0643` (dated 2026-12-20) |
| P4 | Prior art: EVM `EXTCODEHASH` (EIP-1052) hash checks; Stellar Registry (complementary). | SUBMISSION, NOVELTY | `url:https://eips.ethereum.org/EIPS/eip-1052` `file:research/NOVELTY.md` | read the sources |
| P5 | Apache-2.0 licensed. | README, SUBMISSION | `grep:LICENSE:Apache License` `grep:LICENSE:Copyright 2026 Aditi Gupta` | — |
