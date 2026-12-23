import '../site.css';
import '../inner.css';
import { PageShell } from '../../components/PageShell';
import { Markdown } from '../../lib/md';
import { readRepo } from '../../lib/claims';

export const metadata = { title: 'Integrate · Pinlock' };

/** docs/INTEGRATE.md, rendered at build time. */
export default function Docs() {
  // The document's own "# " title becomes the band heading; the rest renders on the sheet.
  const src = readRepo('docs/INTEGRATE.md');
  const title = /^# (.*)$/m.exec(src)?.[1] ?? 'Integrate';
  return (
    <PageShell label="Docs" title={title} lead={<p className="tiny">Rendered from <code>docs/INTEGRATE.md</code>.</p>}>
      <div className="doc"><Markdown src={src.replace(/^# .*\r?\n/m, '')} base="docs" /></div>
    </PageShell>
  );
}
