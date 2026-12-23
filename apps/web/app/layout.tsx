import type { ReactNode } from 'react';
import { isPublished } from '../lib/published';
import { SiteNav } from '../components/SiteNav';
import { Motion } from '../components/Motion';
import { Archivo, Barlow, Barlow_Condensed, JetBrains_Mono, Overpass_Mono } from 'next/font/google';

const sans = Barlow({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--f-sans', display: 'swap', preload: false });
const cond = Barlow_Condensed({ subsets: ['latin'], weight: ['500', '700'], variable: '--f-cond', display: 'swap', preload: false });
const archivo = Archivo({ subsets: ['latin'], weight: ['500', '700', '900'], variable: '--f-archivo', display: 'swap' });
const jbm = JetBrains_Mono({ subsets: ['latin'], weight: ['500', '700'], variable: '--f-jbm', display: 'swap' });
const mono = Overpass_Mono({ subsets: ['latin'], weight: ['400', '600'], variable: '--f-mono', display: 'swap', preload: false });

export const metadata = {
  title: 'Pinlock',
  description: "Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review. Companion tool: Pinlock Scan.",
};

export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#15110F' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${archivo.variable} ${jbm.variable} ${sans.variable} ${cond.variable} ${mono.variable}`}>
      <head>
        {/* Mark JS early so reveal-on-scroll content doesn't flash; CSS shows it anyway after 2.5 s. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      </head>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <SiteNav scanHref={isPublished('asset A') ? '/scan/?q=asset A' : '/scan/'} pinsHref={isPublished('asset A') ? '/pins/?q=asset A' : '/pins/'} />
        <main className="wrap" id="main">
          {children}
        </main>
        <Motion />
      </body>
    </html>
  );
}
