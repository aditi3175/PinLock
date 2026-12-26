// The one gate for named issuers' findings: shown only when the site is built
// with NEXT_PUBLIC_SHOW_FINDINGS=true AND the issuer is marked published in
// findings-published.json (set by `npm run findings:restore -- --issuer <name>`).
import gate from './findings-published.json';
import { SHOW_FINDINGS } from './flags';
import generated from './findings-targets.generated.json';

const issuers = gate.issuers as Record<string, { published: boolean }>;
export const isPublished = (issuer: string): boolean => SHOW_FINDINGS && issuers[issuer]?.published === true;

/** Recorded scans, pin plans and examples the findings build can ship. Agreed issuers' entries are in
 *  findings-targets.source.json, the rest in outreach/private (gitignored). snapshot.mts writes
 *  findings-targets.generated.json with only the entries whose issuers are all published (flag ON). */
type Entry = unknown[]; // [...values, issuers: string[], order: number]
export type TargetSources = Partial<Record<'scans' | 'pins' | 'defaultScan' | 'defaultPin' | 'vaultExample', Entry[]>>;
export type VaultExample = { lead: string; input: string; short: string };
export type Targets = { scans: string[]; pins: Record<string, string>; defaultScan: string | null; defaultPin: string | null; vaultExample: VaultExample | null };
export function selectTargets(...sources: TargetSources[]): Targets {
  const all = (k: keyof TargetSources): Entry[] => sources.flatMap((s) => s[k] ?? []).sort((a, b) => (a.at(-1) as number) - (b.at(-1) as number));
  const ok = (e: Entry) => (e.at(-2) as string[]).every(isPublished);
  const first = (k: keyof TargetSources) => (all(k).find(ok)?.[0] ?? null);
  return {
    scans: all('scans').filter(ok).map((e) => e[0] as string),
    pins: Object.fromEntries(all('pins').filter(ok).map((e) => [e[0] as string, e[1] as string])),
    defaultScan: first('defaultScan') as string | null, defaultPin: first('defaultPin') as string | null,
    vaultExample: first('vaultExample') as VaultExample | null,
  };
}
const T = generated as unknown as Partial<Targets>; // {} with the findings flag OFF
export const publishedScans = (): string[] => T.scans ?? [];
export const publishedPins = (): Record<string, string> => T.pins ?? {};
export const defaultScan = (): string | null => T.defaultScan ?? null;
export const defaultPin = (): string | null => T.defaultPin ?? null;
export const vaultExample = (): VaultExample | null => T.vaultExample ?? null;
