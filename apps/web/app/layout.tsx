import type { ReactNode } from 'react';
import { isPublished } from '../lib/published';
import { SiteNav } from '../components/SiteNav';
import { Motion } from '../components/Motion';
import { Archivo, JetBrains_Mono } from 'next/font/google';

const archivo = Archivo({ subsets: ['latin'], weight: ['500', '700', '900'], variable: '--f-archivo', display: 'swap' });
const jbm = JetBrains_Mono({ subsets: ['latin'], weight: ['500', '700'], variable: '--f-jbm', display: 'swap' });

export const metadata = {
  title: 'Pinlock',
  icons: { icon: [{ url: '/favicon.ico', sizes: 'any' }, { url: '/icon.svg', type: 'image/svg+xml' }] },
  description: "Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review. Companion tool: Pinlock Scan.",
};

export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#15110F' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${archivo.variable} ${jbm.variable}`}>
      <head>
        {/* Mark JS early so reveal-on-scroll content doesn't flash; CSS shows it anyway after 2.5 s. */}
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
        {/* Page motion (site.css): set before the first paint, so [data-load] content starts hidden and drops in
            instead of fading out and back. Off with reduced motion; a safety timer shows load-in content anyway. */}
        <script dangerouslySetInnerHTML={{ __html: "if(!matchMedia('(prefers-reduced-motion: reduce)').matches){var h=document.documentElement;h.classList.add('motion');setTimeout(function(){h.classList.add('motion-late')},4000)}" }} />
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
