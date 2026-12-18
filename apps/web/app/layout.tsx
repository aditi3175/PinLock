import './globals.css';
import type { ReactNode } from 'react';
import { SHOW_FINDINGS } from '../lib/flags';

export const metadata = {
  title: 'Pinlock',
  description: 'Who can change the Stellar contracts you depend on, proven by simulation. Read-only.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <div className="in">
            <a className="brand" href="/">Pinlock</a>
            <nav>
              <a href={SHOW_FINDINGS ? '/scan/?q=asset A' : '/scan/'}>Scan</a>
              <a href={SHOW_FINDINGS ? '/pins/?q=asset A' : '/pins/'}>Pins for a contract</a>
              <a href="/demo/">Pinlock demo (testnet)</a>
            </nav>
          </div>
        </header>
        <main>
          {children}
          <footer>
            Read-only. Every "proven" row is a simulation with recording auth against Stellar mainnet; nothing is signed or sent.
            "1 on-chain key" means one signature is enough on-chain. It says nothing about how that key is held, and may be by design or disclosed.
          </footer>
        </main>
      </body>
    </html>
  );
}
