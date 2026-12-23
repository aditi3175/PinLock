import './globals.css';
import type { ReactNode } from 'react';
import { isPublished } from '../lib/published';
import { Logo } from '../components/Logo';
import { Nav } from '../components/Nav';
import { Motion } from '../components/Motion';

export const metadata = {
  title: 'Pinlock',
  description: "Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review. Companion tool: Pinlock Scan.",
};

export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#060912' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* Mark JS early so reveal-on-scroll content doesn't flash; CSS shows it anyway after 2.5 s. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      </head>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <header className="top">
          <div className="wrap">
            <a className="brand" href="/"><Logo /> Pinlock</a>
            <Nav scanHref={isPublished('asset A') ? '/scan/?q=asset A' : '/scan/'} pinsHref={isPublished('asset A') ? '/pins/?q=asset A' : '/pins/'} />
          </div>
        </header>
        <main className="wrap" id="main">
          {children}
        </main>
        <Motion />
      </body>
    </html>
  );
}
