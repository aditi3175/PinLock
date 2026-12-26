// Issuer-specific context notes: SOURCE ONLY. Never import this from the site (app/, components/, or any
// module they import). scripts/snapshot.mts reads it at build time and writes lib/issuer-notes.generated.json
// with only the notes the findings gate allows (flag ON and the issuer published); with the flag OFF that
// file is {} and no note text exists anywhere in apps/web/out. scripts/check-structure.mjs (npm run verify) checks both.
// Wording chosen by the project; cites only the issuer's own published material. Never say an issuer
// reviewed or approved anything. No quotes from issuers' emails and no names of people.

/** Rendered as: `${text}<a href=url>${linkText} ↗</a>.` */
export type IssuerNoteSource = { gate: string; code: string; issuer: string; text: string; linkText: string; url: string | null };

/** Ondo's public Security Philosophy article. Set to its public URL (not a mail link). */
export const ONDO_SECURITY_URL: string | null = 'https://ondo.finance/blog/ondo-security-philosophy';

export const ISSUER_NOTES: IssuerNoteSource[] = [
  {
    gate: 'USDY', code: 'USDY', issuer: 'GAJMPX5NBOG6TQFPQGRABJEEB2YE7RFRLUKJDZAZGAD5GFX4J7TADAZ6',
    text: "Ondo's published Security Philosophy describes controls beyond on-chain permissions: ",
    linkText: 'ondo.finance/blog/ondo-security-philosophy', url: ONDO_SECURITY_URL,
  },
];

/** Issuer findings must not ship without the issuer's note: fail the build if a needed link is missing. */
export function assertIssuerNotes(codes: string[]) {
  if (codes.includes('USDY') && !ONDO_SECURITY_URL) {
    throw new Error("USDY findings need Ondo's note: set ONDO_SECURITY_URL in apps/web/lib/issuer-notes.source.ts (Ondo's public Security Philosophy URL)");
  }
}
