import type { ReactNode } from 'react';
import { PageFooter } from './PageFooter';
import { InnerScript } from './InnerScript';

/** Inner-page layout in the home design system: dark band (mono pink label + big heading + lead),
 *  content on a cream sheet with 56px rounded top, then a one-line footer (the end section is on the home page only). */
export function PageShell({ label, title, lead, note, id, children }: { label: string; title: ReactNode; lead?: ReactNode; note?: ReactNode; id?: string; children: ReactNode }) {
  return (
    <>
      <section className="dark band">
        <div className="wrap">
          <span className="mono" data-load style={{ color: 'var(--pink)', display: 'inline-block' }}>● {label}</span>
          <h1 data-load style={{ ['--i' as string]: 1 }}>{title}</h1>
          {lead && <div className="band-lead" data-load style={{ ['--i' as string]: 2 }}>{lead}</div>}
        </div>
      </section>
      <div className="isheet" id="sheet" data-sec>
        <div className="wrap" id={id}>{children}</div>
      </div>
      <PageFooter note={note} />
      <InnerScript />
    </>
  );
}
