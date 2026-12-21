export const metadata = { title: 'How it works · Pinlock' };

/** The full wording behind each home-page card (each statement is in docs/CLAIMS.md). */
export default function Features() {
  return (
    <div className="page">
      <h1>How it works</h1>
      <p className="lead">The details behind each card on the home page. Evidence for every statement: <a href="/proof/">Proof</a>. Integration guide: <a href="/docs/">Docs</a>.</p>

      <section className="card ok-card detail" id="refuses">
        <span className="badge b-ok">does</span>
        <h2>Refuses changed dependencies</h2>
        <p>Your contract refuses a dependency whose Wasm code changed, or (for asset contracts) whose admin or admin code changed, until governance re-pins after a fixed delay. Indirect dependencies too, with <code>require_pinned</code>.</p>
      </section>

      <section className="card warn-card detail" id="scope">
        <span className="badge b-warn">scope</span>
        <h2>New calls, not funds already held</h2>
        <p>For asset contracts it protects <b>new calls</b> through your contract (deposits, swaps). It can&apos;t stop a freeze or clawback of funds your contract already holds.</p>
      </section>

      <section className="card detail" id="roles">
        <span className="badge b-grey">doesn&apos;t</span>
        <h2>See roles inside admin contracts</h2>
        <p>Roles stored inside an admin contract (minter, blocklister, pauser) change without any code or admin change. Pins can&apos;t see those; Pinlock Scan shows them. Re-run it to see changes.</p>
      </section>

      <section className="card detail" id="warn">
        <span className="badge b-out">adopt safely</span>
        <h2>Warn mode</h2>
        <p>Per dependency: a change lets the call through and emits a <code>PinlockMismatch</code> event instead of refusing. Switching to enforce is immediate; switching back to warn waits out the delay. Proven on testnet: a deposit went through with the event in its own transaction.</p>
      </section>

      <section className="card detail" id="registry">
        <span className="badge b-out">Stellar Registry</span>
        <h2>Pin by name and version</h2>
        <p><code>pin_named</code> pins the hash a Registry publishes for a name and version, and pins the registry too. <code>repin_named</code> moves to the next published version at once in a managed registry, otherwise through the delay. The fast re-pin is proven on testnet against our own instance of the unmodified Stellar Registry v0.9.0 contract; on the official registry, the fast path applies to names its manager has approved. On the official registry we proved pin by name, the delayed re-pin and the refusal of an unpublished version.</p>
      </section>

      <section className="card detail" id="mainnet">
        <span className="badge b-out">mainnet scan</span>
        <h2>Most dependencies are indirect</h2>
        <p>Read-only pin plans of 3 major Stellar DeFi protocols on mainnet (2026-12-20): at least 45 dependency contracts; 35 of the 44 pinnable ones (80%) are indirect, and trees go up to 4 levels. Pinning only what a contract calls directly would miss them.</p>
        <p className="small muted"><b>Caveat:</b> the protocols aren&apos;t named and the per-protocol output stays private until they&apos;ve seen it, so this number can&apos;t be re-checked from the repo alone (only the combined counts are). To get the same kind of numbers for any contract: <code>npm run scan -- --pins --json &lt;contract&gt;</code> per protocol, then <code>node scripts/aggregate-pins.mjs &lt;plans…&gt;</code>. Evidence: <a href="/proof/#M2">M2</a>.</p>
      </section>

      <section className="card detail" id="blend">
        <span className="badge b-out">real protocol</span>
        <h2>Blend v2 fork: oracle pinned</h2>
        <p>Fork of Blend v2 at <code>0bf9b74d22</code>, the same contract code as Blend&apos;s v2.0.0 release, whose Wasm Blend&apos;s v2 and v2.1 mainnet deployments run (same hashes, checked read-only). <b>SDK bump</b> (contract logic unchanged; tests and one test mock updated only for SDK API changes, +441/−396 lines; 481/481 pass) <b>+ Pinlock integration</b> (+122 lines in the pool, +255 lines of new tests, no upstream line changed; the same 481 Blend tests pass unchanged, plus 5 new Pinlock tests). A pool that opts in pins its oracle. A changed oracle then refuses new risk (new borrows, collateral withdrawals by users with debt: <code>#7007</code>) until a delayed re-pin, but never halts health checks, liquidations or auctions: they go on and emit <code>PinlockMismatch</code>. For a lending protocol, halting liquidations would itself put the pool at risk. Same borrow: +3.0% CPU instructions, +111 stroops (SDK fee estimate); pool Wasm +29.7%. A demonstration in our repo, not deployed; Blend does not use or endorse Pinlock.</p>
        <p className="small muted"><b>License:</b> Pinlock&apos;s Apache-2.0 license covers our own code only. <code>integrations/blend-v2</code> stays under Blend&apos;s own terms: its <code>LICENSE</code> file says MIT, while its crate metadata says AGPL-3.0, so we treat the whole folder, including the Pinlock lines we added in it, as available under the stricter of those terms (AGPL-3.0). Both notices are kept unchanged and nothing is relicensed.</p>
      </section>
    </div>
  );
}
