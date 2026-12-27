// A small Markdown renderer for our own docs (headings, paragraphs, lists,
// code blocks, tables, quotes, inline code/bold/italic/links). Build time only.
import type { ReactNode } from 'react';
import { REPO, SHOW_GITHUB } from './flags';

/** Repo-relative links: CLAIMS.md and INTEGRATE.md are pages on this site; other files open on GitHub,
 *  or are plain text while SHOW_GITHUB is off (null). */
function href(u: string, base: string): string | null {
  if (u.startsWith(REPO)) return SHOW_GITHUB ? u : null;
  if (/^(https?:|mailto:|#|\/)/.test(u)) return u;
  const parts = (base + '/' + u).split('/');
  const st: string[] = [];
  for (const p of parts) { if (p === '..') st.pop(); else if (p && p !== '.') st.push(p); }
  const path = st.join('/');
  if (path === 'docs/CLAIMS.md') return '/proof/';
  if (path.startsWith('docs/INTEGRATE.md')) return '/docs/' + (path.split('#')[1] ? '#' + path.split('#')[1] : '');
  return SHOW_GITHUB ? `${REPO}/blob/main/${path}` : null;
}

export function inline(s: string, base = 'docs', key = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)\s]+\))|(\*[^*\s][^*]*\*)/g;
  let last = 0, m: RegExpExecArray | null, n = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const t = m[0], k = `${key}-${n++}`;
    if (m[1]) out.push(<code key={k}>{t.slice(1, -1)}</code>);
    else if (m[2]) out.push(<b key={k}>{inline(t.slice(2, -2), base, k)}</b>);
    else if (m[3]) {
      const j = t.indexOf('](');
      const u = href(t.slice(j + 2, -1), base);
      if (u === null) out.push(<span key={k}>{inline(t.slice(1, j), base, k)}</span>);
      else out.push(<a key={k} href={u} {...(u.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}>{inline(t.slice(1, j), base, k)}</a>);
    } else out.push(<i key={k}>{inline(t.slice(1, -1), base, k)}</i>);
    last = m.index + t.length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}

const slug = (s: string) => s.toLowerCase().replace(/`/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function Markdown({ src, base = 'docs' }: { src: string; base?: string }) {
  const lines = src.split(/\r?\n/);
  const out: ReactNode[] = [];
  let i = 0, k = 0;
  const isBlockStart = (l: string) => /^(#{1,4} |```|\||>|\s*([-*]|\d+\.) )/.test(l) || l.trim() === '---';
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const key = `b${k++}`;
    const h = /^(#{1,4}) (.*)$/.exec(l);
    if (h) {
      const Tag = (`h${h[1].length}`) as 'h1' | 'h2' | 'h3' | 'h4';
      out.push(<Tag key={key} id={slug(h[2])}>{inline(h[2], base, key)}</Tag>); i++; continue;
    }
    if (l.startsWith('```')) {
      const body: string[] = []; i++;
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
      i++; out.push(<pre key={key} className="code"><code>{body.join('\n')}</code></pre>); continue;
    }
    if (l.trim() === '---') { out.push(<hr key={key} />); i++; continue; }
    if (l.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith('|')) {
        const r = lines[i++].trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());
        if (!r.every((c) => /^:?-+:?$/.test(c))) rows.push(r);
      }
      out.push(<div key={key} className="tablewrap"><table><thead><tr>{rows[0].map((c, j) => <th key={j}>{inline(c, base)}</th>)}</tr></thead>
        <tbody>{rows.slice(1).map((r, a) => <tr key={a}>{r.map((c, j) => <td key={j}>{inline(c, base)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    if (l.startsWith('>')) {
      const body: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) body.push(lines[i++].replace(/^>\s?/, ''));
      out.push(<blockquote key={key}>{inline(body.join(' '), base, key)}</blockquote>); continue;
    }
    const li = /^(\s*)([-*]|\d+\.) (.*)$/.exec(l);
    if (li) {
      const ordered = /\d/.test(li[2]);
      const items: { depth: number; text: string }[] = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*]|\d+\.) (.*)$/.exec(lines[i]);
        if (m) { items.push({ depth: m[1].length >= 2 ? 1 : 0, text: m[3] }); i++; continue; }
        if (lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && items.length) { items[items.length - 1].text += ' ' + lines[i].trim(); i++; continue; }
        break;
      }
      const L = ordered ? 'ol' : 'ul';
      const top: ReactNode[] = [];
      for (let a = 0; a < items.length; a++) {
        if (items[a].depth) continue;
        const kids: ReactNode[] = [];
        for (let b = a + 1; b < items.length && items[b].depth; b++) kids.push(<li key={b}>{inline(items[b].text, base, `${key}-${b}`)}</li>);
        top.push(<li key={a}>{inline(items[a].text, base, `${key}-${a}`)}{kids.length > 0 && <ul>{kids}</ul>}</li>);
      }
      out.push(L === 'ol' ? <ol key={key}>{top}</ol> : <ul key={key}>{top}</ul>); continue;
    }
    const body: string[] = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) body.push(lines[i++].trim());
    if (!body.length) { body.push(lines[i++]); }
    out.push(<p key={key}>{inline(body.join(' '), base, key)}</p>);
  }
  return <div className="md">{out}</div>;
}
