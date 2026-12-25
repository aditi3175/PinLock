// Page footers: mainnet scan pages are read-only; testnet pages show real,
// signed testnet transactions made with throwaway keys. Each fact is a short label + one sentence.
export function Footer({ net }: { net: 'mainnet' | 'testnet' }) {
  return (
    <footer className="facts">
      {net === 'mainnet' ? (
        <>
          <p><span className="fl">Read-only</span>Every &ldquo;proven&rdquo; row is a simulation with recording auth on Stellar mainnet. Nothing is signed or sent.</p>
          <p><span className="fl">1 on-chain key</span>One signature is enough on-chain. It doesn&apos;t show how that key is held, and it can be by design or disclosed.</p>
        </>
      ) : (
        <p><span className="fl">Testnet</span>Throwaway keys. Transactions were really signed and submitted on testnet; nothing touches mainnet.</p>
      )}
    </footer>
  );
}
