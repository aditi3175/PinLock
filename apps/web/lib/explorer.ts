// stellar.expert links and short addresses. Plain module: usable from server and client components.
export type Net = 'mainnet' | 'testnet';
export const shortAddr = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);
const base = (net: Net) => `https://stellar.expert/explorer/${net === 'mainnet' ? 'public' : 'testnet'}`;
// Horizon fallback for a testnet transaction (stellar.expert stays the first link).
export const horizonTx = (h: string) => `https://horizon-testnet.stellar.org/transactions/${h}`;
/** The Horizon URL for a stellar.expert testnet tx URL, or null for anything else. */
export const horizonFor = (u?: string) => { const m = /stellar\.expert\/explorer\/testnet\/tx\/([0-9a-f]{64})/.exec(u ?? ''); return m ? horizonTx(m[1]) : null; };
export const explorer = (a: string, net: Net) => `${base(net)}/${a.startsWith('C') ? 'contract' : 'account'}/${a}`;
