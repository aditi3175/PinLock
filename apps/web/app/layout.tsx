import './globals.css';
import type { ReactNode } from 'react';
import { isPublished } from '../lib/published';
import { Logo } from '../components/Logo';

export const metadata = {
  title: 'Pinlock',
  description: "Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review. Companion tool: Pinlock Scan.",
};

export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#0b0d12' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <div className="wrap">
            <a className="brand" href="/"><Logo /> Pinlock</a>
            <nav>
              <a href={isPublished('asset A') ? '/scan/?q=asset A' : '/scan/'}>Scan</a>
              <a href={isPublished('asset A') ? '/pins/?q=asset A' : '/pins/'}>Pins</a>
              <a href="/demo/">Testnet demo</a>
              <a href="/proof/">Proof</a>
              <a href="/docs/">Docs</a>
            </nav>
          </div>
        </header>
        <main className="wrap">
          {children}
        </main>
      </body>
    </html>
  );
}
