/** "Why this is new on Soroban" and "Who it's for". Each row links to its claims in docs/CLAIMS.md (/proof). */
const ev = (ids: string[]) => ids.map((id, i) => <span key={id}>{i ? ', ' : ''}<a href={`/proof/#${id}`}>{id}</a></span>);

const NEW: { h: string; p: React.ReactNode; ids: string[] }[] = [
  { h: 'Asset contracts have no Wasm to hash', ids: ['L3', 'L4'],
    p: <>A Stellar Asset Contract is built into the network, so a code-hash pin (the EVM <code>EXTCODEHASH</code> approach) can&apos;t see its admin change. Pinlock pins the SAC&apos;s admin address and the admin&apos;s own code.</> },
  { h: 'Deep dependencies fail closed', ids: ['L6', 'T3'],
    p: <>If you pin C, a change of C is refused even though B&apos;s own check passes.</> },
  { h: 'Who must sign is proven, not guessed', ids: ['S1', 'S9'],
    p: <>Scan simulates each sensitive call with recording auth, so the network names who must sign. Functions it didn&apos;t simulate are listed as not checked.</> },
  { h: 'Each layer for what it can see', ids: ['L30', 'T15', 'T16'],
    p: <>On-chain pins refuse changed code in the same transaction. A CI baseline check catches storage re-points (a middle contract switching its child) when it runs, which pins can&apos;t see.</> },
];

export function WhyNew() {
  return (
    <section aria-labelledby="why-new">
      <h2 id="why-new">Why this is new on Soroban</h2>
      <div className="grid g2">
        {NEW.map((r) => (
          <div key={r.h} className="card mini">
            <h3>{r.h}</h3>
            <p className="small muted">{r.p}</p>
            <span className="tiny faint">Evidence: {ev(r.ids)}</span>
          </div>
        ))}
      </div>
      <p className="small muted" style={{ marginTop: 12 }}>
        Prior art: EVM contracts pin code with <code>EXTCODEHASH</code> allowlists. Monitoring services (e.g. OpenZeppelin Monitor / Defender, Forta) alert on upgrades and admin changes; Pinlock refuses on-chain, in the same transaction.
        Stellar Registry records what a contract is, by name and version, and Pinlock can pin by it.
        Explorers such as stellar.expert show a contract&apos;s code hash and admin, but nothing refuses a call when they change.
      </p>
    </section>
  );
}

export function WhoUses() {
  return (
    <section aria-labelledby="who-for">
      <h2 id="who-for">Who it&apos;s for</h2>
      <div className="grid g2">
        <div className="card mini">
          <h3>Protocol teams: the library</h3>
          <p className="small muted">Pin what your contract calls and guard the calls that open risk. Example: the <a href="#blend">Blend v2 fork</a>, where a changed oracle refuses new borrows but never halts liquidations. Guide: <a href="/docs/">Docs</a>.</p>
        </div>
        <div className="card mini">
          <h3>Curators and risk teams: Scan and the Action</h3>
          <p className="small muted">No integration needed. Run <a href="/scan/">Scan</a> before listing an asset or protocol (who can change it, proven by simulation), and the Pinlock check Action against a committed baseline in a scheduled CI job, so a change fails a job instead of going unnoticed.</p>
        </div>
      </div>
    </section>
  );
}
