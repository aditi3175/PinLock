// Chain access for Pinlock Scan. Everything resolve() needs goes through the
// ChainReader interface, and every result is plain JSON, so a run can be
// recorded once against mainnet and replayed offline in tests.

import {
  Account, Address, Contract, Keypair, Networks, TransactionBuilder, contract, nativeToScVal,
  StrKey, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk';
import { Buffer } from 'buffer';

export type Net = 'mainnet' | 'testnet';

export type Executable = { kind: 'wasm'; hash: string } | { kind: 'stellar_asset' };

export interface InstanceInfo {
  executable: Executable;
  /** Instance storage as JSON-safe native values. */
  storage: { key: unknown; val: unknown }[];
}

/** Normalised output type: only what role discovery needs. */
export type OutType = 'address' | 'option<address>' | 'vec<address>' | 'none' | 'other';

export interface FnSpec {
  name: string;
  inputs: { name: string; type: string }[];
  output: OutType;
}

export interface AccountInfo {
  flags: number;
  thresholds: { master: number; low: number; med: number; high: number };
  signers: { key: string; weight: number }[];
}

export type CallArg =
  | { t: 'symbol' | 'string' | 'address' | 'bytes' | 'i128' | 'u64'; v: string }
  | { t: 'u32'; v: number }
  | { t: 'bool'; v: boolean }
  | { t: 'void' | 'vec'; v: '' };
/**
 * `signers`: addresses whose authorization the call needs, from simulation in
 * recording-auth mode. 'source' means the transaction source account itself.
 */
export type CallResult = { ok: true; value: unknown; signers?: string[] } | { ok: false; error: string };

export interface ChainReader {
  readonly net: Net;
  readonly passphrase: string;
  /** Highest ledger sequence seen in any response so far. */
  ledger(): number;
  instance(id: string): Promise<InstanceInfo | null>;
  spec(wasmHash: string): Promise<FnSpec[]>;
  account(g: string): Promise<AccountInfo | null>;
  /** Read-only call via simulation. Never submits. */
  call(id: string, fn: string, args?: CallArg[]): Promise<CallResult>;
  /**
   * A persistent storage entry of contract `id`, keyed by a vector of `key`
   * (how a `#[contracttype]` enum variant is stored). null if absent.
   * Optional: readers without it (old fixtures) just skip what needs it.
   */
  persistent?(id: string, key: CallArg[]): Promise<unknown | null>;
}

export const PASSPHRASE: Record<Net, string> = { mainnet: Networks.PUBLIC, testnet: Networks.TESTNET };
export const DEFAULT_RPC: Record<Net, string> = {
  mainnet: 'https://mainnet.sorobanrpc.com',
  testnet: 'https://soroban-testnet.stellar.org',
};

/** bigint -> string, bytes -> hex, recursively; output is JSON-safe. */
export function toJson(v: unknown): unknown {
  if (typeof v === 'bigint') return v.toString();
  if (v instanceof Uint8Array) return Buffer.from(v).toString('hex');
  if (Array.isArray(v)) return v.map(toJson);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, toJson(x)]));
  }
  return v;
}

function normaliseOutput(outputs: unknown[]): OutType {
  if (!outputs.length) return 'none';
  const j = JSON.stringify(outputs[0]);
  if (j === '"address"') return 'address';
  if (j === '{"option":{"value_type":"address"}}') return 'option<address>';
  if (j === '{"vec":{"element_type":"address"}}') return 'vec<address>';
  return 'other';
}

function hex(v: unknown): string {
  const b = (v as { value?: Uint8Array })?.value ?? (v as Uint8Array);
  return Buffer.from(b).toString('hex');
}

const instanceKey = (id: string) =>
  xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(id).toScAddress(),
    key: xdr.ScVal.scvLedgerKeyContractInstance(),
    durability: xdr.ContractDataDurability.persistent,
  }));

function scArg(a: CallArg): xdr.ScVal {
  switch (a.t) {
    case 'symbol': return xdr.ScVal.scvSymbol(a.v);
    case 'string': return nativeToScVal(a.v, { type: 'string' });
    case 'u32': return nativeToScVal(a.v, { type: 'u32' });
    case 'u64': return nativeToScVal(BigInt(a.v), { type: 'u64' });
    case 'i128': return nativeToScVal(BigInt(a.v), { type: 'i128' });
    case 'bool': return xdr.ScVal.scvBool(a.v);
    case 'bytes': return xdr.ScVal.scvBytes(Buffer.from(a.v, 'hex'));
    case 'address': return new Address(a.v).toScVal();
    case 'void': return xdr.ScVal.scvVoid();
    case 'vec': return xdr.ScVal.scvVec([]);
  }
}

/** Strkey for an ScAddress in the SDK 17 object model. */
function scAddressToString(a: any): string {
  if (a?.type === 'scAddressTypeAccount') {
    return StrKey.encodeEd25519PublicKey(Buffer.from(a.accountId.ed25519.value ?? a.accountId.ed25519));
  }
  if (a?.type === 'scAddressTypeContract') {
    return StrKey.encodeContract(Buffer.from(a.contractId.value ?? a.contractId));
  }
  return Address.fromScAddress(a).toString();
}

/** Who must sign, from simulated auth entries (recording mode). */
function authSigners(auth: any[] | undefined): string[] {
  const out = new Set<string>();
  for (const e of auth ?? []) {
    const c = e.credentials;
    if (!c || c.type === 'sorobanCredentialsSourceAccount') { out.add('source'); continue; }
    const addr = (c.addressV2 ?? c.address)?.address;
    if (addr) out.add(scAddressToString(addr));
  }
  return [...out];
}

/** Live reader over Soroban RPC. Read-only: only getLedgerEntries and simulateTransaction. */
export class RpcReader implements ChainReader {
  readonly passphrase: string;
  private server: rpc.Server;
  private seen = 0;
  private specCache = new Map<string, FnSpec[]>();
  // Simulation needs a source account object but never submits; any key works.
  private source = new Account(Keypair.random().publicKey(), '0');

  constructor(readonly net: Net = 'mainnet', url = DEFAULT_RPC[net]) {
    this.passphrase = PASSPHRASE[net];
    this.server = new rpc.Server(url);
  }

  ledger() { return this.seen; }
  private note(l: number | undefined) { if (l && l > this.seen) this.seen = l; }

  async instance(id: string): Promise<InstanceInfo | null> {
    const r = await this.server.getLedgerEntries(instanceKey(id));
    this.note(r.latestLedger);
    if (!r.entries.length) return null;
    const inst = (r.entries[0].val as any).contractData.val.instance;
    const exe = inst.executable;
    const executable: Executable = exe.type === 'contractExecutableWasm'
      ? { kind: 'wasm', hash: hex(exe.wasmHash) }
      : { kind: 'stellar_asset' };
    const storage = (inst.storage ?? []).map((m: any) => ({
      key: toJson(scValToNative(m.key)),
      val: toJson(scValToNative(m.val)),
    }));
    return { executable, storage };
  }

  async spec(wasmHash: string): Promise<FnSpec[]> {
    const hit = this.specCache.get(wasmHash);
    if (hit) return hit;
    const r = await this.server.getLedgerEntries(xdr.LedgerKey.contractCode(
      new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasmHash, 'hex') })));
    this.note(r.latestLedger);
    if (!r.entries.length) throw new Error(`code ${wasmHash} not found`);
    const code = Buffer.from((r.entries[0].val as any).contractCode.code);
    const fns = contract.Spec.fromWasm(code).funcs().map((f: any) => ({
      name: String(f.name),
      inputs: f.inputs.map((i: any) => ({ name: String(i.name), type: String(i.type.type) })),
      output: normaliseOutput(f.outputs),
    }));
    this.specCache.set(wasmHash, fns);
    return fns;
  }

  async account(g: string): Promise<AccountInfo | null> {
    const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(g).xdrAccountId() }));
    const r = await this.server.getLedgerEntries(key);
    this.note(r.latestLedger);
    if (!r.entries.length) return null;
    const a = (r.entries[0].val as any).account;
    const th = Buffer.from(a.thresholds.value ?? a.thresholds);
    return {
      flags: Number(a.flags),
      thresholds: { master: th[0], low: th[1], med: th[2], high: th[3] },
      signers: a.signers.map((s: any) => ({ key: signerKey(s.key), weight: Number(s.weight) })),
    };
  }

  async call(id: string, fn: string, args: CallArg[] = []): Promise<CallResult> {
    const tx = new TransactionBuilder(this.source, { fee: '100', networkPassphrase: this.passphrase })
      .addOperation(new Contract(id).call(fn, ...args.map(scArg)))
      .setTimeout(30).build();
    const sim = await this.server.simulateTransaction(tx);
    this.note((sim as any).latestLedger);
    if (rpc.Api.isSimulationError(sim)) return { ok: false, error: firstErrorLine(sim.error) };
    const result = (sim as any).result;
    const retval = result?.retval;
    return { ok: true, value: retval ? toJson(scValToNative(retval)) : null, signers: authSigners(result?.auth) };
  }

  async persistent(id: string, key: CallArg[]): Promise<unknown | null> {
    const k = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
      contract: new Address(id).toScAddress(),
      key: xdr.ScVal.scvVec(key.map(scArg)),
      durability: xdr.ContractDataDurability.persistent,
    }));
    const r = await this.server.getLedgerEntries(k);
    this.note(r.latestLedger);
    if (!r.entries.length) return null;
    return toJson(scValToNative((r.entries[0].val as any).contractData.val));
  }
}

function signerKey(k: any): string {
  // SDK 17 SignerKey: { type: 'signerKeyTypeEd25519', ed25519: Uint256 } | other types
  if (k?.type === 'signerKeyTypeEd25519') {
    return StrKey.encodeEd25519PublicKey(Buffer.from(k.ed25519?.value ?? k.ed25519));
  }
  return String(k?.type ?? 'unknown');
}

function firstErrorLine(e: string): string {
  const line = e.split('\n').find((l) => /Error\(|panic|failed/i.test(l)) ?? e.split('\n')[0];
  return line.trim().slice(0, 200);
}

// ---------------------------------------------------------------- record / replay

export interface Recording {
  net: Net;
  ledger: number;
  instance: Record<string, InstanceInfo | null>;
  spec: Record<string, FnSpec[]>;
  account: Record<string, AccountInfo | null>;
  call: Record<string, CallResult>;
  /** persistent() reads; absent in fixtures recorded before it existed. */
  persistent?: Record<string, unknown | null>;
  /**
   * Entries deliberately left out of a committed fixture (scripts/redact-fixture.mjs).
   * A redacted call reads back as a failed simulation saying so; a redacted
   * account reads back as unknown (null). Tests can't see what was removed.
   */
  redacted?: { call: string[]; account: string[]; why: string };
}

const callKey = (id: string, fn: string, args: CallArg[] = []) =>
  `${id}.${fn}(${args.map((a) => `${a.t}:${a.v}`).join(',')})`;

/** Wraps a live reader and keeps every response, for saving as a fixture. */
export class RecordingReader implements ChainReader {
  readonly rec: Recording;
  constructor(private inner: ChainReader) {
    this.rec = { net: inner.net, ledger: 0, instance: {}, spec: {}, account: {}, call: {} };
  }
  get net() { return this.inner.net; }
  get passphrase() { return this.inner.passphrase; }
  ledger() { return this.inner.ledger(); }
  async instance(id: string) { return (this.rec.instance[id] = await this.inner.instance(id)); }
  async spec(h: string) { return (this.rec.spec[h] = await this.inner.spec(h)); }
  async account(g: string) { return (this.rec.account[g] = await this.inner.account(g)); }
  async call(id: string, fn: string, args: CallArg[] = []) {
    return (this.rec.call[callKey(id, fn, args)] = await this.inner.call(id, fn, args));
  }
  async persistent(id: string, key: CallArg[]) {
    if (!this.inner.persistent) return null;
    const v = await this.inner.persistent(id, key);
    (this.rec.persistent ??= {})[callKey(id, 'persistent', key)] = v;
    return v;
  }
  /** Merge this recording over `base` (an earlier recording), for saving. */
  merged(base: Recording | null): Recording {
    return {
      net: this.rec.net,
      ledger: Math.max(base?.ledger ?? 0, this.inner.ledger()),
      instance: { ...base?.instance, ...this.rec.instance },
      spec: { ...base?.spec, ...this.rec.spec },
      account: { ...base?.account, ...this.rec.account },
      call: { ...base?.call, ...this.rec.call },
      persistent: { ...base?.persistent, ...this.rec.persistent },
    };
  }
}

/** Offline reader over a saved Recording. Unrecorded reads throw, so tests can't silently pass. */
export class FixtureReader implements ChainReader {
  readonly passphrase: string;
  readonly net: Net;
  constructor(private rec: Recording) {
    this.net = rec.net;
    this.passphrase = PASSPHRASE[rec.net];
  }
  ledger() { return this.rec.ledger; }
  private get<T>(table: Record<string, T>, k: string, what: string): T {
    if (!(k in table)) throw new Error(`fixture missing ${what} ${k}`);
    return table[k];
  }
  async instance(id: string) { return this.get(this.rec.instance, id, 'instance'); }
  async spec(h: string) { return this.get(this.rec.spec, h, 'spec'); }
  async account(g: string) {
    if (this.rec.redacted?.account.includes(g)) return null;
    return this.get(this.rec.account, g, 'account');
  }
  async call(id: string, fn: string, args: CallArg[] = []): Promise<CallResult> {
    const k = callKey(id, fn, args);
    if (this.rec.redacted?.call.includes(k)) return { ok: false, error: `redacted from this recording: ${this.rec.redacted.why}` };
    return this.get(this.rec.call, k, 'call');
  }
  async persistent(id: string, key: CallArg[]) { return this.get(this.rec.persistent ?? {}, callKey(id, 'persistent', key), 'persistent'); }
}
