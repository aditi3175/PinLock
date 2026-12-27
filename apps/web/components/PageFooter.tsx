import type { ReactNode } from 'react';
import { REPO, SHOW_GITHUB, DEMO_VIDEO } from '../lib/flags';

/** Inner pages' footer: one quiet strip with the page's own note (read-only / testnet), else the project line,
 *  the demo video link, and the GitHub link while SHOW_GITHUB is on. id="end" lets InnerScript switch the nav back to dark. */
export function PageFooter({ note }: { note?: ReactNode }) {
  return (
    <div className="pagefoot" id="end">
      <div className="wrap">
        {note ?? <span>PINLOCK · STELLAR HACKS: FULL ORBIT</span>}
        <a className="pf-gh" href={DEMO_VIDEO} target="_blank" rel="noopener">Watch the demo (2:45) ↗</a>
        {SHOW_GITHUB && <a className="pf-gh" href={REPO} target="_blank" rel="noreferrer">Source on GitHub →</a>}
      </div>
    </div>
  );
}
