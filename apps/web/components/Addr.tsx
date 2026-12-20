'use client';
// A Stellar address, shortened (CALC…2PP5), full on hover, with a copy button
// and a link to stellar.expert on the right network.
import { useState } from 'react';

import { explorer, shortAddr, type Net } from '../lib/explorer';
export type { Net } from '../lib/explorer';

export function Addr({ a, net, label, href }: { a: string; net: Net; label?: string; href?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="addr">
      <a href={href ?? explorer(a, net)} title={a} target={href ? undefined : '_blank'} rel="noreferrer">{shortAddr(a)}</a>
      <button type="button" aria-label={`Copy ${a}`} title={copied ? 'Copied' : 'Copy full address'}
        onClick={() => { navigator.clipboard?.writeText(a).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); }); }}>
        {copied ? '✓' : '⧉'}
      </button>
      {label && <span className="lbl">{label}</span>}
    </span>
  );
}
