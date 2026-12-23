// Pinlock mark: a padlock drawn as a panel switch plate (cream on the black header).
export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path d="M10.5 14 V10 a5.5 5.5 0 0 1 11 0 V14" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="square" />
      <rect x="6" y="14" width="20" height="15" rx="1.5" fill="currentColor" />
      <circle cx="16" cy="20.5" r="2.4" fill="#1d1d1b" />
      <rect x="15" y="21.5" width="2" height="4.4" fill="#1d1d1b" />
    </svg>
  );
}
