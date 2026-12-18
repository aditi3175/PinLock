// Node-only file I/O for recordings. Kept out of reader.ts so the browser
// build (apps/web) can use RpcReader without pulling in node:fs.
import { readFileSync, writeFileSync } from 'node:fs';
import { FixtureReader, type Recording, type RecordingReader } from './reader.ts';

export function loadFixture(path: string | URL): FixtureReader {
  return new FixtureReader(JSON.parse(readFileSync(path, 'utf8')));
}

export function saveRecording(r: RecordingReader, path: string, merge = true): void {
  let base: Recording | null = null;
  if (merge) { try { base = JSON.parse(readFileSync(path, 'utf8')); } catch { base = null; } }
  writeFileSync(path, JSON.stringify(r.merged(base), null, 1) + '\n');
}
