import './globals.css';
import type { ReactNode } from 'react';
import { isPublished } from '../lib/published';
import { Logo } from '../components/Logo';
import { Nav } from '../components/Nav';
import { Motion } from '../components/Motion';
import { Barlow, Barlow_Condensed, Overpass_Mono } from 'next/font/google';

const sans = Barlow({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--f-sans', display: 'swap' });
const cond = Barlow_Condensed({ subsets: ['latin'], weight: ['500', '700'], variable: '--f-cond', display: 'swap' });
const mono = Overpass_Mono({ subsets: ['latin'], weight: ['400', '600'], variable: '--f-mono', display: 'swap' });

export const metadata = {
  title: 'Pinlock',
  description: "Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review. Companion tool: Pinlock Scan.",
};

export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#1d1d1b' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${cond.variable} ${mono.variable}`}>
      <head>
        {/* Mark JS early so reveal-on-scroll content doesn't flash; CSS shows it anyway after 2.5 s. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      </head>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <header className="top">
          <div className="wrap">
            <a className="brand" href="/"><Logo /> Pinlock <span className="brand-lamp" title="locked" aria-hidden="true" /></a>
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
