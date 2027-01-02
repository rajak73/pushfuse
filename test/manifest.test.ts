// action.yml is what GitHub reads before it runs a line of the action, so a mistake there stops every workflow
// that uses it. It has to parse, and to declare exactly the inputs the action reads.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

const ROOT = resolve(import.meta.dirname, '..');
const read = (path: string): string => readFileSync(resolve(ROOT, path), 'utf8');

interface Manifest {
  inputs: Record<string, { description?: unknown; default?: unknown }>;
  outputs: Record<string, { description?: unknown }>;
  runs: { using?: unknown; main?: unknown };
}

test('action.yml parses, and declares every input the action reads and no other', () => {
  const manifest = parse(read('action.yml'), { strict: true, uniqueKeys: true }) as Manifest;
  assert.deepEqual(manifest.runs, { using: 'node24', main: 'dist/action.js' });

  // Inputs are read by name, as input('name') or number('name').
  const used = new Set([...read('src/action.ts').matchAll(/\b(?:input|number)\('([a-z-]+)'\)/g)].map((m) => m[1]!));
  assert.deepEqual(Object.keys(manifest.inputs).sort(), [...used].sort());
  for (const [name, spec] of [...Object.entries(manifest.inputs), ...Object.entries(manifest.outputs)]) {
    assert.equal(typeof spec.description, 'string', `${name} has a description`);
  }
  assert.deepEqual(Object.keys(manifest.outputs), ['blown', 'partial', 'decision', 'reason', 'agent', 'agent-confidence']);
});
