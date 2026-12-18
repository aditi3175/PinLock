// Page footers: mainnet scan pages are read-only; testnet pages show real,
// signed testnet transactions made with throwaway keys.
export function Footer({ net }: { net: 'mainnet' | 'testnet' }) {
  return (
    <footer>
      {net === 'mainnet'
        ? <>Read-only. Every "proven" row is a simulation with recording auth against Stellar mainnet; nothing is signed or sent.
            "1 on-chain key" means one signature is enough on-chain. It says nothing about how that key is held, and may be by design or disclosed.</>
        : <>Testnet demo with throwaway keys. Transactions were really signed and submitted on testnet; nothing touches mainnet.</>}
    </footer>
  );
}
