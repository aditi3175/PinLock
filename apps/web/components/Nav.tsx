'use client';
// Top navigation with the active page marked (aria-current + underline).
import { usePathname } from 'next/navigation';

export function Nav({ scanHref, pinsHref }: { scanHref: string; pinsHref: string }) {
  const path = usePathname() ?? '/';
  const items = [
    { href: scanHref, base: '/scan', label: 'Scan' },
    { href: pinsHref, base: '/pins', label: 'Pins' },
    { href: '/demo/', base: '/demo', label: 'Testnet demo' },
    { href: '/proof/', base: '/proof', label: 'Proof' },
    { href: '/docs/', base: '/docs', label: 'Docs' },
  ];
  return (
    <nav aria-label="Main">
      {items.map((it) => {
        const on = path === it.base || path.startsWith(`${it.base}/`);
        return <a key={it.base} href={it.href} aria-current={on ? 'page' : undefined} className={on ? 'on' : undefined}>{it.label}</a>;
      })}
    </nav>
  );
}
