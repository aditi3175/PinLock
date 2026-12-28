# Pinlock

[![verify](https://github.com/aditi3175/PinLock/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/aditi3175/PinLock/actions/workflows/verify.yml)

**Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review.**

Pinlock is a Soroban library. Your contract pins the contracts it calls, and the ones they call (by Wasm code hash, or for an asset contract by its admin and the admin's code), and refuses on-chain, in the same transaction, when one changes, until governance re-pins after a notice period. **Pinlock Scan**, the companion tool, shows who can change a Stellar asset or contract, proven by simulation, and plans which dependencies to pin.

**Live:** [site](https://pinlock-scan.vercel.app) · [testnet demo](https://pinlock-scan.vercel.app/demo/) · [proof (every claim and its evidence)](https://pinlock-scan.vercel.app/proof/) · [Scan](https://pinlock-scan.vercel.app/scan/) · [pins of a contract](https://pinlock-scan.vercel.app/pins/) · [integration guide](docs/INTEGRATE.md)

**Demo video (2:45):** https://www.youtube.com/watch?v=xeygyQBowyY

[![Pinlock demo video](https://img.youtube.com/vi/xeygyQBowyY/maxresdefault.jpg)](https://www.youtube.com/watch?v=xeygyQBowyY)

![Pinlock home page: "You see one contract. It runs on many."](docs/images/home.jpg)

## The problem

When your contract calls an oracle, a token or a vault, it gets whatever that contract's code does today. An upgrade nobody on your side reviewed changes your behaviour, and so does an upgrade one level further down: if your vault calls an oracle and the oracle reads its price from a source, upgrading the source changes your deposits although the oracle's code never changed. For a Stellar asset contract (SAC) there is no Wasm to hash at all: what can change is its admin, which can mint, claw back and freeze.

On mainnet (read-only, 3 major DeFi protocols, 2026-12-20, combined counts only), 35 of the 44 pinnable dependencies (80%) are indirect, and the trees go up to 4 levels deep ([M2](https://pinlock-scan.vercel.app/proof/#M2)). Pinning only what you call directly would miss most of them.

## How it works

### Where the pin check happens

```mermaid
flowchart LR
  U(["User"]) -->|deposit| V["Your vault<br/>(Pinlock runs inside it)"]
  V --> C{"pinlock::require_pinned<br/>live state = pinned state?<br/>(every pin, direct and indirect)"}
  C -->|"all match"| O["Oracle<br/>direct pin: Code(hash)"]
  O -->|reads price| S["Rate source<br/>indirect pin: Code(hash)"]
  C -->|"all match"| T["Token (SAC)<br/>direct pin: admin + admin's code"]
  C -->|"one changed"| X["Refused: Error(Contract, #7007)<br/>the whole transaction fails, no funds move"]
```

The check runs right before the dependency call, in the same transaction, so nothing can change between "checked" and "called" ([L1](https://pinlock-scan.vercel.app/proof/#L1), [L2](https://pinlock-scan.vercel.app/proof/#L2)). With the rate source pinned, its upgrade is refused even though the oracle the vault calls is unchanged ([L6](https://pinlock-scan.vercel.app/proof/#L6), [T3](https://pinlock-scan.vercel.app/proof/#T3)). A SAC is pinned by its admin address and the admin's code; a change of either is refused with `#7008` / `#7009` ([L3](https://pinlock-scan.vercel.app/proof/#L3)).

### A guarded call, from pin to re-pin

```mermaid
sequenceDiagram
  actor G as Governance
  actor U as User
  participant V as Vault (Pinlock)
  participant O as Oracle
  G->>V: pin(oracle): stores Code(v1)
  U->>V: deposit
  V->>O: live code is v1, matches: call goes ahead
  Note over O: the oracle is upgraded to v2
  U->>V: deposit
  V-->>U: refused: #35;7007 CodeChanged, no funds moved
  G->>V: queue_observed(oracle): queues Code(v2)
  Note over V: notice period, at least 1 hour (MIN_DELAY), with an event users can see
  U->>V: deposit during the notice period
  V-->>U: still refused: #35;7010 RepinPending
  Note over V: notice period over: the re-pin to Code(v2) takes effect
  U->>V: deposit
  V->>O: live code is v2, matches: call goes ahead
```

The `#7007` refusal and the recovery happened as real testnet transactions ([T1](https://pinlock-scan.vercel.app/proof/#T1), [T2](https://pinlock-scan.vercel.app/proof/#T2)). A deposit during the notice period is refused with `#7010` in the tests ([L8](https://pinlock-scan.vercel.app/proof/#L8)), and that refusal also happened on testnet in the registry demo ([T11](https://pinlock-scan.vercel.app/proof/#T11)). Re-pins always need governance and the delay ([L8](https://pinlock-scan.vercel.app/proof/#L8), [L11](https://pinlock-scan.vercel.app/proof/#L11)).

![The testnet demo: the deposit was refused on-chain with #7007 CodeChanged](docs/images/demo.png)

### Pinlock Scan

```mermaid
flowchart LR
  I["Asset (CODE:ISSUER)<br/>or contract (C…)"] --> R["Resolve<br/>issuer → SAC → admin contract → roles"]
  R --> P["Simulate each sensitive call<br/>with recording auth<br/>(nothing signed or sent)"]
  P --> K["Count keys<br/>fewest on-chain signatures per power"]
  K --> T["Report<br/>power table + functions not checked"]
  P -.->|"can't prove"| N["labelled unproven"]
  I --> D["Pin plan (--pins)<br/>dependency tree from instance storage, up to 4 levels"]
  D --> PP["Each pin: direct or indirect, value to expect,<br/>stored pin vs live, what pins can't see"]
```

The network names who must sign, so powers are proven rather than guessed from function names, and Scan lists what it didn't simulate ([S1](https://pinlock-scan.vercel.app/proof/#S1), [S2](https://pinlock-scan.vercel.app/proof/#S2), [S9](https://pinlock-scan.vercel.app/proof/#S9), [S4](https://pinlock-scan.vercel.app/proof/#S4)). The site runs every scan in the browser against public RPC: no backend, no API keys ([S6](https://pinlock-scan.vercel.app/proof/#S6)).

![Pins of the deep-dependency vault: the rate source, an indirect pin, changed since pinned](docs/images/pins.png)

### How the repo fits together

```mermaid
flowchart TB
  subgraph chain ["On-chain (Rust, soroban-sdk 30)"]
    L["contracts/pinlock<br/>the library"]
    VD["contracts/vault-demo<br/>example integrator"]
    BF["integrations/blend-v2<br/>Blend v2 fork, oracle pinned"]
    FX["contracts/fixtures<br/>test contracts"]
  end
  subgraph off ["Off-chain (TypeScript)"]
    CORE["packages/core<br/>Pinlock Scan + CLI"]
    WEB["apps/web<br/>the site"]
    ACT[".github/actions/pinlock-check<br/>baseline check in CI"]
  end
  SC["scripts/<br/>testnet deploys, verify-live, verify-claims"]
  PR["proofs/<br/>testnet txs, archive, Blend results"]
  CL["docs/CLAIMS.md<br/>every public claim + evidence"]
  L --> VD
  L --> BF
  FX -.->|used by tests| L
  CORE --> WEB
  CORE --> ACT
  VD -->|deployed on testnet by| SC
  SC -->|records| PR
  PR --> WEB
  CL --> WEB
  SC -->|"verify:claims checks"| CL
```

## Quick start: integrate in your contract

The three calls, as in [docs/INTEGRATE.md](docs/INTEGRATE.md) (worked example: [`contracts/vault-demo`](contracts/vault-demo/src/lib.rs)). `Cargo.toml`:

```toml
[dependencies]
soroban-sdk = "30"
pinlock = { git = "https://github.com/aditi3175/PinLock", tag = "v0.1.0" }
```

1. **Initialise** in the constructor ([INTEGRATE §2](docs/INTEGRATE.md#2-initialise-in-the-constructor)):

```rust
pub fn __constructor(env: Env, governance: Address, token: Address, oracle: Address, delay: u64)
    -> Result<(), PinlockError>
{
    pinlock::init(&env, governance, delay)?;
    env.storage().instance().set(&DataKey::Token, &token);
    env.storage().instance().set(&DataKey::Oracle, &oracle);
    Ok(())
}
```

2. **Pin** from governance ([INTEGRATE §4](docs/INTEGRATE.md#4-pin-from-governance)):

```rust
pub fn pin_all(env: Env) -> Result<(), PinlockError> {
    pinlock::pin(&env, &token_addr(&env))?;
    pinlock::pin(&env, &oracle_addr(&env))?;
    Ok(())
}
```

3. **Guard** the call ([INTEGRATE §5](docs/INTEGRATE.md#5-guard-the-calls)):

```rust
pub fn deposit(env: Env, from: Address, amount: i128) -> Result<i128, VaultError> {
    from.require_auth();
    // ...
    pinlock::require_pinned(&env);   // every pinned dependency, direct and indirect
    let rate: i128 = env.invoke_contract(&orc, &Symbol::new(&env, "rate"), Vec::<Val>::new(&env));
    token::Client::new(&env, &tok).transfer(&from, &env.current_contract_address(), &amount);
    // ...
}
```

`delay` must be at least 3,600 s; build with `stellar contract build` (stellar-cli 30+). Don't guard exits: users must still be able to withdraw when a dependency changed. To find the indirect dependencies to pin: `npm run scan -- --pins --testnet <your contract>`.

## How to run

- **Prerequisites:** Node 22 and npm (the version CI uses; the repo has no `.nvmrc` or `engines` field). For the contracts only: Rust (CI uses 1.100.1) with the `wasm32v1-none` target, and stellar-cli 30+.
- **Setup:** `npm ci`
- **Environment variables:** none. The site, Scan, `verify` and `verify:live` need no keys and no `.env`: they are read-only and use public RPC and Horizon endpoints. The maintainer commands listed under [Verify it yourself](#verify-it-yourself) sign testnet transactions or deploy, and need a Stellar key or a Vercel login.
- **Run the demo site locally:** `npm run web`, then open http://localhost:3000
- **Run all checks:** `npm run verify`; re-check the testnet proofs live: `npm run verify:live` (details in [Verify it yourself](#verify-it-yourself)).
- **Live site:** https://pinlock-scan.vercel.app
- **Contract IDs and transaction hashes:** [Evidence](#evidence) below, and every one in [docs/CLAIMS.md](docs/CLAIMS.md).

## Evidence

Every number below comes from its row in [docs/CLAIMS.md](docs/CLAIMS.md), and `npm run verify` checks that it does.

<!-- evidence:start -->
| What | Claim |
|---|---|
| On testnet, after the oracle upgrade, the next deposit failed on-chain with `#7007` ([failed tx](https://stellar.expert/explorer/testnet/tx/160a247de112b18c6c1aab99ecf50b4c7f2dfdc568c51e105c14f5a54b96d284), [Horizon](https://horizon-testnet.stellar.org/transactions/160a247de112b18c6c1aab99ecf50b4c7f2dfdc568c51e105c14f5a54b96d284)); no funds moved | [T1](https://pinlock-scan.vercel.app/proof/#T1), [L2](https://pinlock-scan.vercel.app/proof/#L2) |
| Deep case on testnet: the oracle is unchanged, its source was upgraded, the deposit failed with `#7007` ([vault](https://stellar.expert/explorer/testnet/contract/CALCXELELS46QW7LATCZJAZSTWKDHOXFYYGHY7VSHXKPWNS6YAX42PP5)) | [T3](https://pinlock-scan.vercel.app/proof/#T3) |
| 112 recorded testnet transactions, each with its own result saved in the repo; 7 on-chain refusals among them | [T17](https://pinlock-scan.vercel.app/proof/#T17) |
| Blend v2 fork: the same 481 Blend tests pass unchanged, plus 7 new Pinlock tests (488 in all) | [B6](https://pinlock-scan.vercel.app/proof/#B6) |
| Cost of the guard on the same borrow: +158,932 CPU instructions (+3.0%), +1 ledger read | [B8](https://pinlock-scan.vercel.app/proof/#B8) |
| Tests: library 91, vault-demo 25, Scan 114 | [P2](https://pinlock-scan.vercel.app/proof/#P2) |
| Mainnet, read-only: 35 of 44 pinnable dependencies (80%) are indirect, up to 4 levels | [M2](https://pinlock-scan.vercel.app/proof/#M2) |
| 79 public claims, each with evidence that `npm run verify` checks | [docs/CLAIMS.md](docs/CLAIMS.md) |
<!-- evidence:end -->

**The Blend fork** ([integrations/README.md](integrations/README.md)): a pool that opts in pins its oracle. A changed oracle refuses new risk (new borrows, collateral withdrawals by users with debt) until a delayed re-pin, but never halts health checks or liquidations ([B7](https://pinlock-scan.vercel.app/proof/#B7)). The cost: until governance re-pins, liquidations run at the changed oracle's prices, so a bad oracle can still liquidate healthy positions; Pinlock here stops new borrowing against those prices, not liquidations. **A fork only, not deployed: Blend does not use or endorse Pinlock.**

## What Pinlock does and doesn't do

- **Refused on-chain, in the same transaction:** a pinned dependency whose Wasm code changed (`#7007`); a SAC whose admin (`#7008`) or admin's code (`#7009`) changed; a missing dependency (`#7005`); a queued re-pin before its delay ends (`#7010`). With `require_pinned`, the same for every indirect dependency you pinned; an empty pinned set fails closed (`#7003`).
- **Trusted:** your contract's governance address (it re-pins, retires and switches modes, each only after a fixed delay of at least 1 hour), and the network itself (`Address::executable()`, a SAC's `admin()`). Pinlock gives users a notice period; it doesn't make governance trustworthy.
- **Only detected, off-chain, when it runs:** a middle contract re-pointed by a setter, role holders inside admin contracts, signer changes on admin accounts (the Pinlock check Action against a committed baseline; Scan shows who must sign each power it simulates). On-chain pins don't see a setter re-point: every pin still matches ([L30](https://pinlock-scan.vercel.app/proof/#L30), [T16](https://pinlock-scan.vercel.app/proof/#T16)).
- **Not covered:** behaviour changes through a dependency's own storage (prices, parameters); dependencies passed as call arguments or computed at runtime; funds your contract already holds (freeze, clawback); replacing the governance address (use a multisig or DAO).
- **Not covered: your own contract's upgrades.** The guards and the delay live in your contract, so whoever can upgrade it can remove them in one upgrade. If your contract is upgradeable, put that upgrade behind a timelock at least as long as Pinlock's delay; see [INTEGRATE, Limits](docs/INTEGRATE.md#9-limits).
- **"1 on-chain key"** means one signature is enough on-chain. It says nothing about how that key is held, and may be by design. On-chain key counts don't show off-chain controls.

Prior art: EVM contracts pin code with `EXTCODEHASH` allowlists. Monitoring services (e.g. OpenZeppelin Monitor / Defender, Forta) alert on upgrades and admin changes; Pinlock refuses on-chain, in the same transaction. Stellar Registry records what a contract is, by name and version, and Pinlock can pin by it ([P4](https://pinlock-scan.vercel.app/proof/#P4), [research/NOVELTY.md](research/NOVELTY.md)).

## Verify it yourself

Read-only: no keys, nothing is signed or sent.

```sh
npm ci
npm run verify                       # contract tests, typecheck, Scan tests, claims ledger (about 5 min after the first build)
npm run verify:live                  # re-read the testnet transactions and re-run the live refusals as simulations (~2 min)
npm run scan -- USDY                 # power table for an asset (mainnet, read-only; or CODE:ISSUER)
npm run scan -- --pins --testnet CALCXELELS46QW7LATCZJAZSTWKDHOXFYYGHY7VSHXKPWNS6YAX42PP5   # pin plan of the deep-dependency vault
npm run scan -- --pins --testnet --baseline .github/pinlock/repoint-demo.json CCGPR6W7OF2ISJCXX4OFA4APWI2DCWFUTJVSAEH634C4QP5ILJP5PAOL   # exits 1: the relay was re-pointed after the baseline
npm run web                          # the site, locally
```

`verify:live` marks a row `ok~` when it is confirmed only in part: the transaction is older than RPC's ~7-day window, so Horizon confirms it succeeded or failed, and its error code and events come from `proofs/tx-archive.json`. If testnet was reset, `verify:live` says so and shows each archived result instead.

From a ZIP download (no git history), `npm run verify` skips the evidence that needs history (commits, diffs) and says so; clone the repo to check those too. Contracts need Rust with the `wasm32v1-none` target and `stellar-cli`. `npm run check:issuers` (the issuer-name check) runs in CI and before every deploy; it needs the private list of issuers not yet named and fails without it.

Maintainer commands (sign testnet transactions or deploy; need keys):

```sh
npm run extend:ttl                   # keep the testnet demo entries alive
npm run deploy:testnet:deep          # deploy a new deep-dependency demo instance
npm run deploy:testnet:repoint       # the re-point demo (setup / change phases)
npm run scan -- --pins --testnet --baseline f.json --update C...   # (re)write a baseline file
npm run deploy:site                  # build + deploy the site to Vercel (needs `npx vercel login`)
npm run deploy:preview               # same build, Vercel preview URL only (production untouched)
```

## Repo layout

| Path | What |
|---|---|
| `contracts/pinlock` | the Pinlock library crate (Rust, soroban-sdk 30) |
| `contracts/vault-demo` | demo vault using the library |
| `contracts/fixtures` | test contracts: upgradeable `dep` (oracle/source), immutable `relay`, SAC admin, manager; Registry v0.9.0 Wasm |
| `packages/core` | Pinlock Scan: resolve, prove, keys, roles, pin plan, baseline, CLI |
| `apps/web` | the static Next.js site |
| `.github/actions/pinlock-check` | GitHub Action: compares a contract's pin plan with a committed baseline (example: `.github/workflows/pinlock-check.yml`, manual-only) |
| `integrations/blend-v2` | Fork of Blend v2 at `0bf9b74d22`: SDK 30 bump + opt-in Pinlock oracle pin (`npm run test:blend`, not part of `verify`) |
| `proofs/` | testnet transactions and live checks (`testnet.json`), each transaction's own result (`tx-archive.json`), Blend results, mainnet pin counts |
| `scripts/` | testnet deploys, `verify-live`, `verify-claims`, `extend-ttl`, Blend runs, site deploy |
| `research/` | mainnet research scripts and notes |
| `docs/` | `CLAIMS.md` (claims ledger), `INTEGRATE.md`, `SUBMISSION.md` |
| `spikes/executable` | the two design spikes on testnet (frozen) |

Design: [ARCHITECTURE.md](ARCHITECTURE.md). Plan: [PLAN.md](PLAN.md).

## Security

Report vulnerabilities privately: see [SECURITY.md](SECURITY.md) for how, what is in scope (library, Scan, Action) and what to expect. Version 0.1: not audited, proven on testnet only, not deployed on mainnet.

## License

Apache-2.0, for our own code. See [LICENSE](LICENSE). Copyright 2026 Aditi Gupta.

Pinlock's Apache-2.0 license covers our own code only. `integrations/blend-v2` stays under Blend's own terms: its `LICENSE` file says MIT, while its crate metadata says AGPL-3.0, so we treat the whole folder, including the Pinlock lines we added in it, as available under the stricter of those terms (AGPL-3.0). Both notices are kept unchanged and nothing is relicensed. See [integrations/README.md](integrations/README.md).

## Hackathon

Built for Stellar Hacks: Full Orbit (DoraHacks / SDF), 2026.
