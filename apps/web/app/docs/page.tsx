import '../site.css';
import '../inner.css';
import './docs.css';
import { Markdown } from '../../lib/md';
import { readRepo } from '../../lib/claims';
import { PageFooter } from '../../components/PageFooter';
import { InnerScript } from '../../components/InnerScript';
import { RouteBar, type Leg } from '../../components/docs/RouteBar';

export const metadata = { title: 'Docs · Pinlock' };

/** The guide's 11 sections, grouped into stages in their own order. */
const LEGS: { key: string; name: string; line: string; steps: number[] }[] = [
  { key: 'setup', name: 'Set up', line: 'Add Pinlock to your contract.', steps: [1, 2, 3] },
  { key: 'protect', name: 'Protect', line: 'Pin what you call. Guard the calls.', steps: [4, 5] },
  { key: 'upgrade', name: 'Upgrade', line: 'Accept a new version, with notice.', steps: [6] },
  { key: 'reference', name: 'Reference', line: 'Error codes, cost, and what pins can’t see.', steps: [7, 8, 9] },
  { key: 'ship', name: 'Ship', line: 'Watch it in CI. Test it.', steps: [10, 11] },
];

type Sec = { n: number; title: string; short: string; body: string };

/** docs/INTEGRATE.md split into its intro and numbered sections. */
function parse(src: string) {
  const title = /^# (.*)$/m.exec(src)?.[1] ?? 'Integrate';
  const parts = src.split(/^## /m);
  const intro = parts[0].replace(/^# .*\r?\n/m, '').trim();
  const secs: Sec[] = parts.slice(1).map((p) => {
    const nl = p.indexOf('\n');
    const head = p.slice(0, nl).trim();
    const m = /^(\d+)\.\s+(.*)$/.exec(head);
    const t = m ? m[2] : head;
    return { n: m ? Number(m[1]) : 0, title: t, short: t.replace(/\s*\(.*\)$/, ''), body: p.slice(nl + 1).trim() };
  });
  return { title, intro, secs };
}

/** Markdown blocks: a fenced code block, a table, a list, a heading or a paragraph. */
function blocks(md: string): string[] {
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const b: string[] = [];
    if (l.startsWith('```')) {
      b.push(lines[i++]);
      while (i < lines.length && !lines[i].startsWith('```')) b.push(lines[i++]);
      if (i < lines.length) b.push(lines[i++]);
    } else if (l.startsWith('|')) {
      while (i < lines.length && lines[i].startsWith('|')) b.push(lines[i++]);
    } else if (/^#{1,4} /.test(l)) {
      b.push(lines[i++]);
    } else if (/^\s*[-*] /.test(l)) {
      while (i < lines.length && (/^\s*[-*] /.test(lines[i]) || /^\s{2,}\S/.test(lines[i]))) b.push(lines[i++]);
    } else {
      while (i < lines.length && lines[i].trim() && !/^(```|\||#{1,4} |\s*[-*] )/.test(lines[i])) b.push(lines[i++]);
    }
    out.push(b.join('\n'));
  }
  return out;
}

const isKey = (b: string) => b.startsWith('```') || b.startsWith('|');

/** What a step shows at once: its text up to and including the first code block or table.
 *  A step with neither shows its first line and each list item's bold lead (or, without bold leads,
 *  its first two blocks). The rest folds away. */
function split(body: string): { now: string; more: string } {
  const bs = blocks(body);
  const k = bs.findIndex(isKey);
  if (k >= 0) return { now: bs.slice(0, k + 1).join('\n\n'), more: bs.slice(k + 1).join('\n\n') };
  const leads = bs.slice(1).map((b) => (/^\s*[-*] \*\*/.test(b)
    ? b.split('\n').filter((l) => /^\s*[-*] /.test(l)).map((l) => l.replace(/^(\s*[-*] \*\*[^*]+\*\*).*$/, '$1')).join('\n')
    : null));
  if (leads.every((x) => x === null)) return { now: bs.slice(0, 2).join('\n\n'), more: bs.slice(2).join('\n\n') };
  return { now: [bs[0], ...leads.filter(Boolean)].join('\n\n'), more: bs.slice(1).join('\n\n') };
}

export default function Docs() {
  const { title, intro, secs } = parse(readRepo('docs/INTEGRATE.md'));
  const byN = new Map(secs.map((s) => [s.n, s]));
  const legs: Leg[] = LEGS.map((l) => ({ key: l.key, name: l.name, steps: l.steps.map((n) => ({ n, title: byN.get(n)?.short ?? '' })) }));
  const lead = intro.split(/\r?\n\r?\n/)[0];
  let station = 0;
  return (
    <div className="docspage">
      <section className="dc-hero">
        <div className="wrap">
          <p className="mono dc-k" data-load>● Docs</p>
          <h1 data-load style={{ ['--i' as string]: 1 }}>{title}</h1>
          <div className="dc-lead" data-load style={{ ['--i' as string]: 2 }}><Markdown src={lead} base="docs" /></div>
          <ol className="dc-map" aria-label="The route">
            {LEGS.map((l, li) => (
              <li key={l.key} className="dc-ml" style={{ ['--s' as string]: l.steps.length }}>
                <a href={`#leg-${l.key}`} className="dc-mn" data-load style={{ ['--i' as string]: 3 + li }}>{l.name}</a>
                <ol>
                  {l.steps.map((n) => {
                    const i = station++;
                    return (
                      <li key={n} className="dc-st" style={{ ['--k' as string]: i }}>
                        <a href={`#step-${n}`}><b>{n}</b><span>{byN.get(n)?.short}</span></a>
                      </li>
                    );
                  })}
                </ol>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <div className="dc-body">
        <RouteBar legs={legs} />
        {LEGS.map((l, li) => {
          const dark = li % 2 === 1;
          return (
            <section key={l.key} id={`leg-${l.key}`} className={`dc-leg ${dark ? 'dark' : 'cream'}`} data-sec {...(dark ? {} : { 'data-light': '' })}>
              <div className="wrap dc-grid">
                <header className="dc-side" data-rv="left">
                  <span className="mono">{l.steps.length > 1 ? `Steps ${l.steps[0]}–${l.steps[l.steps.length - 1]}` : `Step ${l.steps[0]}`}</span>
                  <h2>{l.name}</h2>
                  <p>{l.line}</p>
                </header>
                <div className="dc-steps">
                  {l.steps.map((n, si) => {
                    const s = byN.get(n);
                    if (!s) return null;
                    const { now, more } = split(s.body);
                    return (
                      <article key={n} id={`step-${n}`} data-step={n} className="dc-step" data-rv style={{ ['--i' as string]: si }}>
                        <h3><b className="mono">{n}</b>{s.title}</h3>
                        <div className="md dc-md"><Markdown src={now} base="docs" /></div>
                        {more && (
                          <details className="dc-more">
                            <summary>More on this step</summary>
                            <div className="md dc-md"><Markdown src={more} base="docs" /></div>
                          </details>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            </section>
          );
        })}
      </div>
      <PageFooter />
      <InnerScript />
    </div>
  );
}
