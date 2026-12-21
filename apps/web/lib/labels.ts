// Human labels for the testnet demo contracts, built from proofs/testnet.json
// (server side, at build time) and passed to client components.
import { readData } from './files';

type Section = { contracts: Record<string, string>; accounts?: Record<string, string> };
const NAMES: Record<string, string> = {
  vault_demo: 'vault-demo', token_sac: 'PLD token', oracle: 'oracle', oracle_relay: 'relay oracle',
  source: 'rate source', governance: 'governance',
  relay: 'relay (with setter)', source_a: 'source A', source_b: 'source B',
};

export function testnetLabels(): Record<string, string> {
  const p = readData<Record<string, Section | string>>('testnet.json');
  const out: Record<string, string> = {};
  if (!p) return out;
  for (const v of Object.values(p)) {
    if (!v || typeof v !== 'object') continue;
    for (const [k, a] of Object.entries(v.contracts ?? {})) if (NAMES[k] && !out[a]) out[a] = NAMES[k];
    if (v.accounts?.user && !out[v.accounts.user]) out[v.accounts.user] = 'depositor';
  }
  return out;
}
