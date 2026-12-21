import type { FnCoverage, KeyInfo, PinPlan, PowerRow, Proof, Resolution, RoleWatch } from '@pinlock/core/browser';
export type ScanData = { kind: 'scan'; source: 'snapshot' | 'live'; resolution: Resolution; proofs: Proof[]; keys: Record<string, KeyInfo>; table: PowerRow[]; roles: RoleWatch[]; checked?: FnCoverage[] };
export type PinsData = { kind: 'pins'; source: 'snapshot' | 'live'; plan: PinPlan };
