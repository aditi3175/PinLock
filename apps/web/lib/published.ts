// The one gate for named issuers' findings: shown only when the site is built
// with NEXT_PUBLIC_SHOW_FINDINGS=true AND the issuer is marked published in
// findings-published.json (set by `npm run findings:restore -- --issuer <name>`).
import gate from './findings-published.json';
import { SHOW_FINDINGS } from './flags';

const issuers = gate.issuers as Record<string, { published: boolean }>;
export const isPublished = (issuer: string): boolean => SHOW_FINDINGS && issuers[issuer]?.published === true;

/** Recorded scans the findings build can ship, with the issuers each one is about. */
const SCANS: [string, string[]][] = [['asset A', ['asset A']], ['USDY', ['USDY']]];
/** Recorded pin plans for named issuers: name -> [input, issuers]. */
const PINS: [string, string, string[]][] = [
  ['asset A', 'asset A', ['asset A']],
  ['asset B-vault', 'C…', ['asset B', 'asset A']],
];
export const publishedScans = (): string[] => SCANS.filter(([, who]) => who.every(isPublished)).map(([a]) => a);
export const publishedPins = (): Record<string, string> =>
  Object.fromEntries(PINS.filter(([, , who]) => who.every(isPublished)).map(([n, input]) => [n, input]));
