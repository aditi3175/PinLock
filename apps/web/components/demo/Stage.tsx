// The replay "stage": user wallet → vault-demo → oracle, drawn for one step of the recorded run.
// Every value comes from proofs/testnet.json (see app/demo/page.tsx, which builds the frames).
// Animations restart per step because the moving parts are keyed by the step number.

export type Kind = 'ready' | 'dep' | 'up' | 'bad' | 'wd' | 'q' | 'repin';
export type Frame = {
  n: number; kind: Kind; ledger: string; url: string; txLabel: string;
  bal: string; balNote: string; vaultSt: string; pin: string; pinTone: '' | 'stale' | 'bad' | 'q';
  over: string; rate: string; code: string; oracleUp: boolean;
  gov: 'off' | 'run' | 'full'; govNote: string; amount: string;
  title: string; text: string; tone: 'ok' | 'up' | 'bad' | '';
};

const Lock = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

export function Stage({ f, head, delay }: { f: Frame; head: string; delay: string }) {
  const moving = f.kind === 'dep' || f.kind === 'repin' || f.kind === 'bad' || f.kind === 'wd';
  const pk = f.kind === 'bad' ? 'bounce' : f.kind === 'wd' ? 'back' : 'in';
  return (
    <div className="stage" aria-label={`Step ${f.n}: ${f.title}`}>
      <div className="st-top">
        <span className="mono">{head}</span>
        <span className="mono">ledger <b>{f.ledger}</b></span>
      </div>
      <div className="sg">
        <div className="sc">
          <div className="sk">User wallet</div>
          <div className="v">{f.bal}</div>
          <div className="s">PLD · {f.balNote}</div>
        </div>
        <div className="track">
          <span className="tl">{f.kind === 'wd' ? 'withdraw' : 'deposit'}</span>
          {moving && <span key={`p${f.n}`} className={`pk ${pk}`}>{f.amount} PLD</span>}
        </div>
        <div className="sc vault">
          <div className="sk">vault-demo</div>
          <div className={`vst t-${f.tone}`}>{f.vaultSt}</div>
          <div className={`pinrow ${f.pinTone}`}><span className="lk"><Lock /></span><span>pin on oracle code</span><b>{f.pin}</b></div>
        </div>
        <div className="track">
          <span className="tl">checks pin</span>
          {(f.kind === 'dep' || f.kind === 'repin' || f.kind === 'bad') && <span key={`b${f.n}`} className={`beam ${f.kind === 'bad' ? 'red' : 'green'}`} />}
        </div>
        <div key={f.kind === 'up' ? `o${f.n}` : 'o'} className={`sc oracle${f.oracleUp ? ' up' : ''}${f.kind === 'up' ? ' flash' : ''}`}>
          <div className="sk">oracle <span className="vb">{f.over}</span></div>
          <div className="v">rate {f.rate}</div>
          <div className="s">code {f.code}</div>
        </div>
      </div>
      <div className={`gov ${f.gov}`}>
        <span>governance · queue_observed(oracle)</span>
        <span className="bar"><i key={`g${f.n}`} /></span>
        <span>{f.govNote}</span>
      </div>
      <div key={`r${f.n}`} className="res">
        <div className={`t t-${f.tone}`}>{f.title}</div>
        {f.url && <a className="mono" href={f.url} target="_blank" rel="noreferrer">{f.txLabel} ↗</a>}
      </div>
      <span className="sr">Notice period {delay}.</span>
    </div>
  );
}
