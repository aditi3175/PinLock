'use client';
// Re-run Pinlock Scan in the browser against public Stellar RPC.
// Read-only: simulation and ledger reads only, no keys, no backend.
import { RpcReader, checkedFunctions, keys, pinplan, powerTable, prove, resolve, roles } from '@pinlock/core/browser';
import type { PinsData, ScanData } from './types';

export async function liveScan(q: string, onStep: (s: string) => void): Promise<ScanData> {
  const reader = new RpcReader('mainnet');
  onStep('resolving SAC, admin and roles…');
  const r = await resolve(q, reader);
  onStep('simulating sensitive calls (recording auth)…');
  const p = await prove(r, reader);
  onStep('reading signer weights and thresholds…');
  const k = await keys(r, p, reader);
  return { kind: 'scan', source: 'live', resolution: r, proofs: p, keys: k, table: powerTable(r, p, k), roles: roles(r), checked: await checkedFunctions(r, p, reader) };
}

export async function livePins(q: string, onStep: (s: string) => void, net: 'mainnet' | 'testnet' = 'mainnet'): Promise<PinsData> {
  onStep(`reading dependencies and their admins${net === 'mainnet' ? ' (mainnet)' : ''}…`);
  return { kind: 'pins', source: 'live', plan: await pinplan(q, new RpcReader(net)) };
}
