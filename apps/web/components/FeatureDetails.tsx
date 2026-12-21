/** What Pinlock does and doesn't do: one collapsible block per feature (title +
 *  one line; the full wording, each statement in docs/CLAIMS.md, opens on click).
 *  Collapsed on the home page; /features renders them open for old links. */
export function FeatureDetails({ open = false }: { open?: boolean }) {
  return (
    <>
      <details className="card ok-card detail" id="refuses" open={open}>
        <summary><span className="badge b-ok">does</span> <h3>Refuses changed dependencies</h3> <span className="small muted">Changed code or asset admin is refused until a delayed re-pin, deep ones too.</span></summary>
        <p>Your contract refuses a dependency whose Wasm code changed, or (for asset contracts) whose admin or admin code changed, until governance re-pins after a fixed delay. Indirect dependencies too, with <code>require_pinned</code>.</p>
      </details>

      <details className="card warn-card detail" id="scope" open={open}>
        <summary><span className="badge b-warn">scope</span> <h3>New calls, not funds already held</h3> <span className="small muted">It can&apos;t stop a freeze or clawback of funds your contract already holds.</span></summary>
        <p>For asset contracts it protects <b>new calls</b> through your contract (deposits, swaps). It can&apos;t stop a freeze or clawback of funds your contract already holds.</p>
      </details>

      <details className="card detail" id="roles" open={open}>
        <summary><span className="badge b-grey">doesn&apos;t</span> <h3>See roles inside admin contracts</h3> <span className="small muted">Roles inside an admin contract change without a code change. Scan shows them.</span></summary>
        <p>Roles stored inside an admin contract (minter, blocklister, pauser) change without any code or admin change. Pins can&apos;t see those; Pinlock Scan shows them. Re-run it to see changes.</p>
      </details>

      <details className="card detail" id="warn" open={open}>
        <summary><span className="badge b-out">adopt safely</span> <h3>Warn mode</h3> <span className="small muted">A changed dependency lets the call through and emits <code>PinlockMismatch</code>.</span></summary>
        <p>Per dependency: a change lets the call through and emits a <code>PinlockMismatch</code> event instead of refusing. Switching to enforce is immediate; switching back to warn waits out the delay. Proven on testnet: a deposit went through with the event in its own transaction.</p>
      </details>

      <details className="card detail" id="registry" open={open}>
        <summary><span className="badge b-out">Stellar Registry</span> <h3>Pin by name and version</h3> <span className="small muted">Pin the hash a Registry publishes for a name and version.</span></summary>
        <p><code>pin_named</code> pins the hash a Registry publishes for a name and version, and pins the registry too. <code>repin_named</code> moves to the next published version at once in a managed registry, otherwise through the delay. The fast re-pin is proven on testnet against our own instance of the unmodified Stellar Registry v0.9.0 contract; on the official registry, the fast path applies to names its manager has approved. On the official registry we proved pin by name, the delayed re-pin and the refusal of an unpublished version.</p>
      </details>

      <details className="card detail" id="mainnet" open={open}>
        <summary><span className="badge b-out">mainnet scan</span> <h3>Most dependencies are indirect</h3> <span className="small muted">On 3 major mainnet DeFi protocols, 80% of the pinnable dependencies are indirect (caveat inside).</span></summary>
        <p>Read-only pin plans of 3 major Stellar DeFi protocols on mainnet (2026-12-20): at least 45 dependency contracts; 35 of the 44 pinnable ones (80%) are indirect, and trees go up to 4 levels. Pinning only what a contract calls directly would miss them.</p>
        <p className="small muted"><b>Caveat:</b> the protocols aren&apos;t named and the per-protocol output stays private until they&apos;ve seen it, so this number can&apos;t be re-checked from the repo alone (only the combined counts are). To get the same kind of numbers for any contract: <code>npm run scan -- --pins --json &lt;contract&gt;</code> per protocol, then <code>node scripts/aggregate-pins.mjs &lt;plans…&gt;</code>. Evidence: <a href="/proof/#M2">M2</a>.</p>
      </details>

      <details className="card detail" id="blend" open={open}>
        <summary><span className="badge b-out">real protocol</span> <h3>Blend v2 fork: oracle pinned</h3> <span className="small muted">A changed oracle refuses new borrows, never liquidations. 481 Blend tests unchanged in the fork + 7 Pinlock tests. Not deployed; not endorsed by Blend.</span></summary>
        <p>Fork of Blend v2 at <code>0bf9b74d22</code>. The fork&apos;s base has the same contract code as Blend&apos;s v2.0.0 release, whose Wasm Blend&apos;s v2 and v2.1 mainnet deployments run (same hashes, checked read-only). <b>SDK bump</b> (contract logic unchanged; tests and one test mock updated only for SDK API changes, +441/−396 lines; 481/481 pass) <b>+ Pinlock integration</b> (+127 lines in the pool, +334 lines of new tests, no upstream line changed; the same 481 Blend tests pass unchanged, plus 7 new Pinlock tests). A pool that opts in pins its oracle. A changed oracle then refuses new risk (new borrows, collateral withdrawals by users with debt: <code>#7007</code>) until a delayed re-pin, but never halts health checks, liquidations or auctions: they go on and emit <code>PinlockMismatch</code>. For a lending protocol, halting liquidations would itself put the pool at risk. The cost: until governance re-pins, liquidations run at the changed oracle&apos;s prices, so a bad oracle can still liquidate healthy positions; Pinlock here stops new borrowing against those prices, not liquidations. Same borrow: +3.0% CPU instructions, +111 stroops (SDK fee estimate); pool Wasm +29.7%. A demonstration in our repo, not deployed; Blend does not use or endorse Pinlock.</p>
        <p className="small muted"><b>License:</b> Pinlock&apos;s Apache-2.0 license covers our own code only. <code>integrations/blend-v2</code> stays under Blend&apos;s own terms: its <code>LICENSE</code> file says MIT, while its crate metadata says AGPL-3.0, so we treat the whole folder, including the Pinlock lines we added in it, as available under the stricter of those terms (AGPL-3.0). Both notices are kept unchanged and nothing is relicensed.</p>
      </details>
    </>
  );
}
