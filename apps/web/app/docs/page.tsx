import '../globals.css';
import { Markdown } from '../../lib/md';
import { readRepo } from '../../lib/claims';

export const metadata = { title: 'Integrate · Pinlock' };

/** docs/INTEGRATE.md, rendered at build time. */
export default function Docs() {
  return (
    <div className="page doc">
      <p className="tiny faint">Rendered from <code>docs/INTEGRATE.md</code>.</p>
      <Markdown src={readRepo('docs/INTEGRATE.md')} base="docs" />
    </div>
  );
}
