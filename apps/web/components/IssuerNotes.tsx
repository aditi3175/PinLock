import { issuerNote, OFFCHAIN_NOTE } from '../lib/issuer-notes';

/** The general off-chain note, plus the issuer's own note when it gave one. */
export function IssuerNotes({ code, issuer, general = true }: { code?: string | null; issuer?: string | null; general?: boolean }) {
  const n = issuerNote(code, issuer);
  return (
    <>
      {n && <p className="note small"><span className="badge b-grey">issuer context</span>{n.text}{' '}
        <a href={n.url} target="_blank" rel="noreferrer">{n.linkText} ↗</a></p>}
      {general && <p className="note small muted">{OFFCHAIN_NOTE}</p>}
    </>
  );
}
