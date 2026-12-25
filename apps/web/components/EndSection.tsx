import type { ReactNode } from 'react';

/** The dark end section from the approved home design: outline "Watch it refuse." marquee, two buttons, footer.
 *  `note` holds a page's own footer text (e.g. the read-only / testnet notes). `flat`: straight top edge. */
export function EndSection({ note, flat }: { note?: ReactNode; flat?: boolean }) {
  return (
    <section className={flat ? 'end dark flat' : 'end dark'} id="end">
      <div style={{ padding: '120px 0 40px', overflow: 'hidden' }} aria-hidden="true">
        <div className="huge" id="huge">{[0, 1, 2, 3].map((i) => <span key={i}>Watch it refuse<b>.</b></span>)}</div>
      </div>
      <div className="wrap" style={{ paddingBottom: 60, position: 'relative' }}>
        <p className="sr-only">Watch it refuse.</p>
        <div className="row rv" style={{ maxWidth: 620 }}>
          <a className="btn pink mag" href="/demo/">Open the testnet demo →</a>
          <a className="btn ghost mag" href="/proof/">Check every claim</a>
        </div>
        {note && <div className="endnote">{note}</div>}
        <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginTop: note ? 28 : 80, paddingTop: 28, borderTop: '1px solid var(--line)', color: 'var(--mute)', fontSize: 12 }}>
          <span>PINLOCK · STELLAR HACKS: FULL ORBIT</span>
        </div>
      </div>
    </section>
  );
}
