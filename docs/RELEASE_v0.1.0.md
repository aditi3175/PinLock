<!--
Draft notes for the GitHub release v0.1.0. Create the tag and release only when
the repository goes public (planned 2026-12-28), from the commit verified then:
  git tag -a v0.1.0 -m "Pinlock v0.1.0" && git push origin v0.1.0
  gh release create v0.1.0 --title "Pinlock v0.1.0" --notes-file docs/RELEASE_v0.1.0.md
Before that: re-run `npm run verify` and `npm run verify:live`, re-check the
counts below against docs/CLAIMS.md, and drop this comment.
Bracketed IDs are rows in docs/CLAIMS.md; npm run verify:claims fails if one
doesn't exist.
-->

# Pinlock v0.1.0

**Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review.** Pinlock Scan, the companion tool, shows who can change a Stellar asset or contract, proven by simulation, and plans which dependencies to pin.

First release. Built for Stellar Hacks: Full Orbit. Version 0.1: not audited, proven on testnet only, not deployed on mainnet.

Site: https://pinlock-peach.vercel.app · Every claim points to its evidence: [/proof](https://pinlock-peach.vercel.app/proof/) and `docs/CLAIMS.md` (checked by `npm run verify`).

## Pinlock library (Rust, `contracts/pinlock`)

- **Pin and refuse in the same transaction.** A guarded call refuses with `#7007 CodeChanged` when a pinned dependency's Wasm code changed; a refused deposit moves no funds. [L1, L2]
- **Asset contracts (SACs).** A SAC has no Wasm of its own, so Pinlock pins its admin address and the admin's code, and refuses with `#7008` / `#7009` when either changes. [L3, L4]
- **Deep dependencies.** `require_pinned` checks every pinned dependency, including indirect ones (A → B → C), and refuses when nothing is pinned. [L6, L7]
- **Re-pins through governance and a delay** of at least one hour: proactive (`queue_repin`) and reactive (`queue_observed`); unpin-then-pin and retire-then-pin can't skip the delay. Up to 16 pins. [L8–L12]
- **Warn mode** per pin: let the call through and emit `PinlockMismatch`. Warn → enforce is immediate; enforce → warn goes through the delay. [L20–L22]
- **Pin by name**: `pin_named` / `repin_named` against the Stellar Registry (v0.9.0). [L23–L25]
- Error codes 7001–7019, 13 events, rules R1–R9. [L16, L28, L29]
- Cost: native host work of about 141k CPU instructions for 1 pin, 392k for 4, 1.59M for 16; a whole 3-pin testnet deposit declared a 2,197,678-instruction limit (of 100M). [K1, K2]

Integration guide: `docs/INTEGRATE.md`. Example integrator with tests: `contracts/vault-demo`.

## Pinlock Scan (TypeScript, `packages/core`, CLI and site)

- **Who can change this asset or contract:** follows an asset to its SAC, admin contract and roles, proves who must sign each sensitive call by simulation with recording auth (nothing is signed or sent), and counts on-chain keys. What it can't prove is labelled "unproven". [S1–S3]
- **Pin plan:** follows contract addresses through instance storage up to 4 levels, marks each pin direct or indirect, and compares stored pins with live values. [S4, S5]
- **Baseline check:** `npm run scan -- --pins --baseline <file> <C…>` fails with a readable diff on a change of dependency code, SAC admin or its code, role holders, or a re-point (a middle contract that now stores a different child, with no code change). [T13, T15]
- Static site, scans run in the browser against public RPC: no backend, no API keys. [S6]

## Pinlock check (GitHub Action, `.github/actions/pinlock-check`)

Runs the baseline check in CI, read-only. On a testnet vault the example workflow passed against its baseline, then failed listing both changes after a real oracle upgrade and SAC admin move. On a second vault it failed naming a re-point after one real `set_source` transaction, while every on-chain pin still matched. [T12, T14, T16]

## Evidence

- **Testnet:** permanent vaults left in their refusing state; `npm run verify:live` re-proves the refusals by simulation at any time. Deep case, warn mode, pin by name on the official testnet registry. [T1–T11] Evidence: `proofs/testnet.json`.
- **Real protocol:** a fork of Blend v2 at `0bf9b74d22` with Pinlock guarding the pool's oracle: 481 Blend tests unchanged + 7 new Pinlock tests pass; a changed oracle refuses new borrows but never halts liquidations; the guard costs +3.0% CPU instructions on a borrow and +29.7% pool Wasm size. Not deployed; Blend does not use or endorse Pinlock. [B1–B9] Evidence: `integrations/README.md`, `proofs/blend-v2-*.json`.
- **Mainnet, read-only:** pin plans of 3 major Stellar DeFi protocols: 35 of 44 pinnable dependencies (80%) are indirect. [M2]
- **Tests:** library 91, vault-demo 25, Scan 114, run in CI on every push. [P1, P2]

## Limits

- **Key custody is invisible on-chain.** "1 on-chain key" says nothing about how the key is held or what off-chain controls apply. [S3]
- **Pins protect new calls, not funds already held:** an asset admin can still freeze or claw back what a contract holds.
- **Role changes** inside admin contracts change neither code nor admin, so on-chain pins can't see them; Scan shows them when you run it. [S7]
- **Re-points:** a middle contract with a setter can switch its child with no code change. On-chain pins don't see that; the baseline check catches it off-chain, but only when it runs. [L30, T15]
- **Dependency discovery reads instance storage only:** addresses passed as call arguments, computed at runtime or kept in other storage are missed, and an address in storage may never be called. [S4]
- **Scan adapter coverage:** powers are proven only for the admin patterns Scan has adapters for. [S2]

## Licence and security

Apache-2.0 for our own code; `integrations/blend-v2` stays under Blend's terms (see the README). [P5, B1] Report vulnerabilities privately: `SECURITY.md`.
