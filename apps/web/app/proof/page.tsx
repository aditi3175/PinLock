import '../site.css';
import '../inner.css';
import { PageShell } from '../../components/PageShell';
import { GROUP_ORDER, siteClaims } from '../../lib/claims';
import { SHOW_FINDINGS } from '../../lib/flags';
import { ProofTable } from '../../components/ProofTable';
import { REPO } from '../../lib/md';

export const metadata = { title: 'Proof · Pinlock' };

export default function Proof() {
  const { shown: all, held } = siteClaims(SHOW_FINDINGS);
  const pieces = all.reduce((n, c) => n + c.evidence.length, 0);
  return (
    <PageShell label="npm run verify:claims" title="Proof"
      lead={<p>Every public claim on this site points to its evidence. <code>npm run verify:claims</code> checks that each piece of evidence exists and says what the claim says.</p>}>
      <p className="small muted">
        {all.length} claims, {pieces} pieces of evidence, rendered from <a href={`${REPO}/blob/main/docs/CLAIMS.md`} target="_blank" rel="noreferrer">docs/CLAIMS.md</a> when
        the site is built. Each row: the claim, the evidence the script checks (tests, testnet transactions, measured numbers, sources), and how to re-check it yourself.
        Testnet transactions are re-checked by <code>npm run verify:live</code>. Evidence links open the repo on GitHub.
        {held > 0 && <> {held} {held === 1 ? 'claim' : 'claims'} about named issuers&apos; mainnet findings {held === 1 ? 'is' : 'are'} held back until those findings are published.</>}
      </p>
      <ProofTable claims={all} groups={GROUP_ORDER} />
    </PageShell>
  );
}
