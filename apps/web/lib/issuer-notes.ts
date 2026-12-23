// Context shown next to issuer findings (site only renders issuer findings when
// NEXT_PUBLIC_SHOW_FINDINGS=true). Wording chosen by the project; cites only the issuer's
// own published material. Never say an issuer reviewed or approved anything. No quotes from
// issuers' emails and no names of people.

/** Shown near every issuer finding and every scan result. */
export const OFFCHAIN_NOTE =
  "On-chain key counts don't show off-chain controls: how a key is held, internal approvals, monitoring and policies aren't visible on-chain.";

/** Ondo's public Security Philosophy article. Set to its public URL (not a mail link). */
export const ONDO_SECURITY_URL: string | null = 'https://ondo.finance/blog/ondo-security-philosophy';

const USDY_ISSUER = 'GAJMPX5NBOG6TQFPQGRABJEEB2YE7RFRLUKJDZAZGAD5GFX4J7TADAZ6';

/** Rendered as: `${text}<a href=url>${linkText} ↗</a>.` */
export type IssuerNote = { text: string; linkText: string; url: string };

/** The issuer's own context note for an asset, if it gave one (and its link is set). */
export function issuerNote(code?: string | null, issuer?: string | null): IssuerNote | null {
  if (code === 'USDY' && (!issuer || issuer === USDY_ISSUER) && ONDO_SECURITY_URL) {
    return {
      text: "Ondo's published Security Philosophy describes controls beyond on-chain permissions: ",
      linkText: 'ondo.finance/blog/ondo-security-philosophy', url: ONDO_SECURITY_URL,
    };
  }
  return null;
}

/** Issuer findings must not ship without the issuer's note: fail the build if a needed link is missing. */
export function assertIssuerNotes(codes: string[]) {
  if (codes.includes('USDY') && !ONDO_SECURITY_URL) {
    throw new Error("USDY findings need Ondo's note: set ONDO_SECURITY_URL in apps/web/lib/issuer-notes.ts (Ondo's public Security Philosophy URL)");
  }
}
