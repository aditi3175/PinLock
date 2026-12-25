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
          <span className="mono" style={{ color: 'var(--pink)' }}>● {label}</span>
          <h1>{title}</h1>
          {lead && <div className="band-lead">{lead}</div>}
        </div>
      </section>
      <div className="isheet" id="sheet">
        <div className="wrap" id={id}>{children}</div>
      </div>
      <PageFooter note={note} />
      <InnerScript />
    </>
  );
}
