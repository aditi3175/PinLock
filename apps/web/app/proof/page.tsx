import '../site.css';
import '../inner.css';
import './proof.css';
import { GROUP_ORDER, siteClaims } from '../../lib/claims';
import { SHOW_FINDINGS } from '../../lib/flags';
import { REPO, REPO_TAG, SHOW_GITHUB } from '../../lib/flags';
import { PageFooter } from '../../components/PageFooter';
import { InnerScript } from '../../components/InnerScript';
import { ProofTopics } from '../../components/proof/ProofTopics';
import { ProofExplorer } from '../../components/proof/ProofExplorer';
import { pageMeta } from '../../lib/meta';

export const metadata = pageMeta('/proof/', 'Proof · Pinlock', 'Every claim this site makes, each tied to evidence a script checks.');

const RUN = [
  { cmd: 'npm run verify:claims', what: 'Checks that every piece of evidence exists and that recorded numbers match the ledger. Offline.' },
  { cmd: 'npm run verify:live', what: 'Re-checks each recorded transaction on-chain. Signs nothing.' },
  { cmd: 'npm run verify', what: 'Contract tests, typecheck, Scan and script tests, then the claims.' },
];

export default function Proof() {
  const { shown, held } = siteClaims(SHOW_FINDINGS);
  const pieces = shown.reduce((n, c) => n + c.evidence.length, 0);
  return (
    <div className="proofpage">
      <section className="pf-hero">
        <div className="wrap">
          <div className="pf-head">
            <div>
              <p className="mono pf-k" data-load>● Proof</p>
              <h1 data-load style={{ ['--i' as string]: 1 }}>Proof</h1>
            </div>
            <p className="pf-lead" data-load style={{ ['--i' as string]: 2 }}>Every claim this site makes, each tied to evidence a script checks.</p>
          </div>
          <ProofTopics claims={shown} groups={GROUP_ORDER} />
          <p className="pf-sum mono" data-load style={{ ['--i' as string]: 12 }}>{shown.length} claims · {pieces} pieces of evidence · <a href="#find">find one ↓</a></p>
        </div>
      </section>

      <section className="pf-sec cream" data-sec data-light>
        <div className="wrap"><ProofExplorer claims={shown} groups={GROUP_ORDER} /></div>
      </section>

      <section className="pf-sec dark" data-sec>
        <div className="wrap">
          <h2 data-rv="left">Run it yourself</h2>
          <div className="pf-cmds">
            {RUN.map((r, i) => (
              <div key={r.cmd} className="pf-c" data-rv style={{ ['--i' as string]: i + 1 }}>
                <code className="mono">$ {r.cmd}</code>
                <p>{r.what}</p>
              </div>
            ))}
          </div>
          <p className="pf-foot" data-rv style={{ ['--i' as string]: 5 }}>
            The ledger: <span className="mono">docs/CLAIMS.md</span>
            {SHOW_GITHUB && <> · <a href={`${REPO}/blob/${REPO_TAG}/docs/CLAIMS.md`} target="_blank" rel="noreferrer">Source ↗</a></>}
            {held > 0 && <> · {held} {held === 1 ? 'claim' : 'claims'} about issuers&apos; mainnet findings {held === 1 ? 'is' : 'are'} held back until those findings are published.</>}
          </p>
        </div>
      </section>
      <PageFooter />
      <InnerScript />
    </div>
  );
}
