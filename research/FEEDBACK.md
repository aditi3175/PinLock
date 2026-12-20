# Feedback log

Feedback on Pinlock from people outside the project: when, who, where, what they said, and what we did with it. Quote exactly; link the message when there is one. Don't record private contact details here.

| Date | Who | Where | What they said | Link | Follow-up |
|---|---|---|---|---|---|
| 2026-12-19 | A developer at The Aha Company (Stellar Registry team); handle: _[add]_ | Discord (reply about Pinlock); channel: _[add]_ | Pinlock is "a different approach than Stellar Registry, might be complementary." | _[add message link]_ | Added Stellar Registry as prior art: `research/NOVELTY.md` section 6 (what it does, how Pinlock differs, how they could combine). Checked whether a contract can map a hash to a name on-chain: not today (name → hash only); the indexer API can do it off-chain. |
| 2026-12-19, 02:57 IST | tupui (The Aha Company). **OK to quote publicly** (permission given 2026-12-19) | Stellar Developers Discord, #developer-chat | "The thing I am not sure we do right now is the check on deep dependencies. Like A -> B -> C -> D if D changes and you just call B which is immutable." | _[add message link]_ | Built 2026-12-20: library `require_pinned` / `require_all` (up to 16 pins); Scan dependency tree with direct and indirect pins; second permanent testnet vault where the oracle can't be upgraded but its source was, and the deposit is refused on-chain with #7007 (`proofs/testnet.json` `persistent_deep`). |
