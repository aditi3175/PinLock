# Developer feedback request (post by Dec 19)

Rule: this goes out **before** the Dec 20 disclosure notes. Do not name any
issuer, asset or contract from `research/` here.

---

## Stellar Dev Discord (#soroban or #dev-help)

Hi all, I'm building a small Soroban library for the Full Orbit hackathon and would really value a few minutes of feedback from people who run protocols.

**The idea:** your contract pins the code of each dependency it calls (token, oracle, pool) at integration time, using `Address::executable()`. Before each call, it checks that the code still matches and refuses in the same transaction if it changed. For SAC tokens it pins the token's `admin()` address and that admin's code hash instead, since the SAC itself can't change. It also catches CAP-0085 fleet re-points, because the lookup returns the resolved hash.

So that normal upgrades don't brick you, re-pins go through your governance address plus a fixed delay. If a dependency announces its new hash ahead of time, you queue it and calls never stop.

It's tested on testnet, and the library has a test for every accept and refuse rule. I haven't published it yet.

Three questions:
1. Would you pin any of your dependencies this way? Which ones?
2. Would a pause during the delay after an unannounced upgrade be acceptable, or a dealbreaker?
3. Is there something you'd need it to pin that it doesn't (oracle config, role holders, something else)?

Happy to share the code or walk through it. Thanks!

---

## GitHub (only if the repo has Discussions open; don't open an Issue for this)

**Title:** Feedback request: on-chain pinning of dependency code/admin (Soroban library)

Hi, I'm working on Pinlock, a small `no_std` Soroban library for the Stellar Full Orbit hackathon, and wanted to ask whether something like it would be useful to [project].

**What it does**
- `pin(dep)` records the dependency's Wasm hash. For a SAC, it records the SAC's `admin()` address plus that admin's executable.
- `require(dep)` before a call: if the hash or admin changed, the call is refused in the same transaction with a typed error (`CodeChanged`, `AdminChanged`, `AdminCodeChanged`).
- Re-pinning needs governance auth and a fixed delay. An announced upgrade can be queued in advance, so it causes no downtime.
- CAP-0085 fleet contracts are covered: `executable()` returns the resolved hash.

**What it doesn't do:** it doesn't stop an upgraded dependency from acting on funds already held, and it doesn't see role changes stored inside an admin contract. Those limits are written down in the README.

**Questions**
1. Which of [project]'s external dependencies, if any, would you want pinned?
2. Is a refusal window after an unannounced upgrade acceptable for you?
3. Anything you'd want pinned that this misses?

No pressure at all. Even a "not useful because X" helps a lot. Thanks for reading.
