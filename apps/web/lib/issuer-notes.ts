// Context shown next to scan results and issuer findings. The issuer-specific notes come from
// issuer-notes.generated.json, written at build time by scripts/snapshot.mts: it holds a note only when the
// site is built with NEXT_PUBLIC_SHOW_FINDINGS=true and that issuer is published (lib/findings-published.json).
// With the flag OFF it is {} and the note text is not in the build at all (not hidden at runtime).
import generated from './issuer-notes.generated.json';

/** Shown near every issuer finding and every scan result (general, names no issuer). */
export const OFFCHAIN_NOTE =
  "On-chain key counts don't show off-chain controls: how a key is held, internal approvals, monitoring and policies aren't visible on-chain.";

/** Rendered as: `${text}<a href=url>${linkText} ↗</a>.` */
export type IssuerNote = { text: string; linkText: string; url: string };
type Generated = Record<string, IssuerNote & { issuer: string }>;
const NOTES = generated as Generated;

/** The issuer's own context note for an asset, if the build includes one. */
export function issuerNote(code?: string | null, issuer?: string | null): IssuerNote | null {
  const n = code ? NOTES[code] : undefined;
  if (!n || (issuer && issuer !== n.issuer)) return null;
  return { text: n.text, linkText: n.linkText, url: n.url };
}
