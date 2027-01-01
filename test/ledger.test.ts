import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { Ledger } from '../src/ledger.ts';
import { tempDir } from './helpers.ts';

const LEDGER = resolve(import.meta.dirname, '../src/ledger.ts');
const push = (n: number) => ({ type: 'push' as const, at: Date.now(), branch: 'main', ref: 'refs/heads/main', sha: `sha${n}`, usd: 0, jobs: 1, by: 'person' });

/** Make a file look as if nobody has touched it for a minute. */
const age = (path: string): void => utimesSync(path, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));

test('a check never removes a lock that another check has taken over', async (t) => {
  const dir = tempDir(t);
  const ledger = new Ledger(dir);
  await ledger.locked(() => {
    // This check took so long that another one decided its lock was stale, and took it.
    writeFileSync(join(dir, 'lock'), 'someone else');
  });
  assert.equal(readFileSync(join(dir, 'lock'), 'utf8'), 'someone else');
});

test('a lock left by a check that died is taken over, and one still in use is not', async (t) => {
  const dir = tempDir(t);
  const ledger = new Ledger(dir, { staleLockMs: 1_000 });
  writeFileSync(join(dir, 'lock'), 'dead');
  age(join(dir, 'lock'));
  assert.equal(await ledger.locked(() => 'ran'), 'ran');
  assert.equal(existsSync(join(dir, 'lock')), false);

  writeFileSync(join(dir, 'lock'), 'alive');
  const waiting = ledger.locked(() => 'ran');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(readFileSync(join(dir, 'lock'), 'utf8'), 'alive');
  // The owner finishes, and the waiter goes ahead.
  rmSync(join(dir, 'lock'));
  assert.equal(await waiting, 'ran');
});

test('only one waiter at a time may break a stale lock', async (t) => {
  const dir = tempDir(t);
  const ledger = new Ledger(dir, { staleLockMs: 1_000 });
  writeFileSync(join(dir, 'lock'), 'dead');
  age(join(dir, 'lock'));
  // Another waiter is breaking it right now.
  writeFileSync(join(dir, 'lock.break'), 'other');
  const waiting = ledger.locked(() => 'ran');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(readFileSync(join(dir, 'lock'), 'utf8'), 'dead');
  // A breaker that died leaves its file behind. Once that is stale too, the lock can be broken.
  age(join(dir, 'lock.break'));
  assert.equal(await waiting, 'ran');
});

test('pushes checked at the same moment from many processes are all written, even after a stale lock', async (t) => {
  const dir = tempDir(t);
  writeFileSync(join(dir, 'lock'), 'dead');
  age(join(dir, 'lock'));
  const script = `
    import { Ledger } from ${JSON.stringify(LEDGER)};
    const ledger = new Ledger(process.argv[1], { staleLockMs: 500 });
    const n = Number(process.argv[2]);
    await ledger.locked(() => ledger.append({ type: 'push', at: Date.now(), branch: 'main', ref: 'refs/heads/main', sha: 'sha' + n, usd: 0, jobs: 1, by: 'person' }));
  `;
  const one = (n: number) =>
    new Promise<void>((done, fail) => execFile(process.execPath, ['--input-type=module', '-e', script, dir, String(n)], (e) => (e ? fail(e) : done())));
  await Promise.all(Array.from({ length: 12 }, (_, n) => one(n)));
  const shas = new Ledger(dir).read().map((e) => (e.type === 'push' ? e.sha : ''));
  assert.deepEqual(shas.sort(), Array.from({ length: 12 }, (_, n) => `sha${n}`).sort());
  // Nothing is left behind: no lock, no breaker and no half-written ledger.
  assert.deepEqual(readdirSync(dir).sort(), ['ledger.jsonl']);
});

test('appending leaves no copy of the ledger behind', (t) => {
  const dir = tempDir(t);
  const a = new Ledger(dir);
  const b = new Ledger(dir);
  a.append(push(1));
  b.append(push(2));
  assert.equal(new Ledger(dir).read().length, 2);
  assert.deepEqual(readdirSync(dir), ['ledger.jsonl']);
});
