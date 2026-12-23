// Wordmark: a padlock whose shackle is a chain link. Inline SVG, no assets.
export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="pl-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8af5d6" /><stop offset="1" stopColor="#2fc79c" />
        </linearGradient>
      </defs>
      {/* shackle drawn as two interlocking chain links */}
      <rect x="7.5" y="2.5" width="10" height="13" rx="5" fill="none" stroke="url(#pl-g)" strokeWidth="2.6" />
      <rect x="14.5" y="2.5" width="10" height="13" rx="5" fill="none" stroke="#46e0b4" strokeOpacity=".55" strokeWidth="2.6" />
      {/* body */}
      <rect x="4" y="13" width="24" height="17" rx="4.5" fill="url(#pl-g)" />
      <circle cx="16" cy="20.2" r="2.4" fill="#060912" />
      <rect x="15" y="21" width="2" height="4.6" rx="1" fill="#060912" />
    </svg>
  );
}
