// stellar.expert links and short addresses. Plain module: usable from server and client components.
export type Net = 'mainnet' | 'testnet';
export const shortAddr = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);
const base = (net: Net) => `https://stellar.expert/explorer/${net === 'mainnet' ? 'public' : 'testnet'}`;
export const explorer = (a: string, net: Net) => `${base(net)}/${a.startsWith('C') ? 'contract' : 'account'}/${a}`;
export const txLink = (h: string, net: Net) => `${base(net)}/tx/${h}`;
