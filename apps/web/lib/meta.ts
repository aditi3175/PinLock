// Page metadata: title, description, canonical URL, Open Graph and Twitter card. Next replaces (doesn't merge)
// a page's openGraph object, so every page gets the complete set from here.
export const SITE = 'https://pinlock-peach.vercel.app';
export const SITE_DESCRIPTION = "Your contract's behaviour changes when a contract it depends on is upgraded or changes hands, even several levels deep. Pinlock makes it refuse until you review. Companion tool: Pinlock Scan.";
const IMAGE = { url: '/og.png', width: 1200, height: 630, alt: 'Pinlock: You see one contract. It runs on many.' };

export function pageMeta(path: string, title: string, description: string) {
  return {
    title, description,
    alternates: { canonical: path },
    openGraph: { type: 'website', siteName: 'Pinlock', url: path, title, description, images: [IMAGE] },
    twitter: { card: 'summary_large_image', title, description, images: [IMAGE.url] },
  };
}
