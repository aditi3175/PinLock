// Chain access for Pinlock Scan. Everything resolve() needs goes through the
// ChainReader interface, and every result is plain JSON, so a run can be
// recorded once against mainnet and replayed offline in tests.

import {
  Account, Address, Contract, Keypair, Networks, TransactionBuilder, contract, nativeToScVal,
  StrKey, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk';
import { readFileSync, writeFileSync } from 'node:fs';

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

export type CallArg = { t: 'symbol' | 'string' | 'u32' | 'address'; v: string | number };
export type CallResult = { ok: true; value: unknown } | { ok: false; error: string };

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
    case 'symbol': return xdr.ScVal.scvSymbol(String(a.v));
    case 'string': return nativeToScVal(String(a.v), { type: 'string' });
    case 'u32': return nativeToScVal(Number(a.v), { type: 'u32' });
    case 'address': return new Address(String(a.v)).toScVal();
  }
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
    const retval = (sim as any).result?.retval;
    return { ok: true, value: retval ? toJson(scValToNative(retval)) : null };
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
  save(path: string, merge = true) {
    let base: Recording | null = null;
    if (merge) { try { base = JSON.parse(readFileSync(path, 'utf8')); } catch { base = null; } }
    const out: Recording = {
      net: this.rec.net,
      ledger: Math.max(base?.ledger ?? 0, this.inner.ledger()),
      instance: { ...base?.instance, ...this.rec.instance },
      spec: { ...base?.spec, ...this.rec.spec },
      account: { ...base?.account, ...this.rec.account },
      call: { ...base?.call, ...this.rec.call },
    };
    writeFileSync(path, JSON.stringify(out, null, 1) + '\n');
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
  static load(path: string | URL) { return new FixtureReader(JSON.parse(readFileSync(path, 'utf8'))); }
  ledger() { return this.rec.ledger; }
  private get<T>(table: Record<string, T>, k: string, what: string): T {
    if (!(k in table)) throw new Error(`fixture missing ${what} ${k}`);
    return table[k];
  }
  async instance(id: string) { return this.get(this.rec.instance, id, 'instance'); }
  async spec(h: string) { return this.get(this.rec.spec, h, 'spec'); }
  async account(g: string) { return this.get(this.rec.account, g, 'account'); }
  async call(id: string, fn: string, args: CallArg[] = []) { return this.get(this.rec.call, callKey(id, fn, args), 'call'); }
}
