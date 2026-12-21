import { claims, GROUP_ORDER } from '../../lib/claims';
import { ProofTable } from '../../components/ProofTable';
import { REPO } from '../../lib/md';

export const metadata = { title: 'Proof · Pinlock' };

export default function Proof() {
  const all = claims();
  const pieces = all.reduce((n, c) => n + c.evidence.length, 0);
  return (
    <div className="page">
      <h1>Proof</h1>
      <p className="lead">Every public claim on this site is checked by <code>npm run verify:claims</code>.</p>
      <p className="small muted">
        {all.length} claims, {pieces} pieces of evidence, rendered from <a href={`${REPO}/blob/main/docs/CLAIMS.md`} target="_blank" rel="noreferrer">docs/CLAIMS.md</a> when
        the site is built. Each row: the claim, the evidence the script checks (tests, testnet transactions, measured numbers, sources), and how to re-check it yourself.
        Testnet transactions are re-checked by <code>npm run verify:live</code>. Evidence links open the repo on GitHub.
      </p>
      <ProofTable claims={all} groups={GROUP_ORDER} />
    </div>
  );
}
