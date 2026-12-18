// Browser-safe entry point: everything except Node file I/O.
export * from './reader.ts';
export * from './resolve.ts';
export { ADAPTERS, storageAdapter, gettersAdapter, accessControlAdapter, short } from './adapters.ts';
export type { Adapter, Finding } from './adapters.ts';
export { ALIASES } from './aliases.ts';
export { renderText } from './render.ts';
export { prove, bySigner, UNPROVEN_NO_AUTH } from './prove.ts';
export type { Proof, ProofStatus, Attempt, ProveOptions, SignerSummary } from './prove.ts';
export { keys, keyInfo } from './keys.ts';
export type { KeyInfo } from './keys.ts';
export { roles, roleKind, ROLE_NOTE } from './roles.ts';
export type { RoleWatch, RoleKind } from './roles.ts';
export { pinplan, addressesIn, pinStateFrom, samePin, PINLOCK_ERRORS } from './pinplan.ts';
export type { PinPlan, PlannedPin, AdminExec, PinValue, StoredPin, CheckResult } from './pinplan.ts';
export { powerTable } from './table.ts';
export type { PowerRow } from './table.ts';
export { renderTable, renderPinPlan } from './render.ts';
