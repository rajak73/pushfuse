import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UNKNOWN, condition, evaluate, resolve } from '../src/expr.ts';

const ctx = { 'github.event_name': 'push', 'github.ref': 'refs/heads/main', 'matrix.os': 'macos-latest', 'matrix.n': 3 };

test('evaluates the expressions workflows really use', () => {
  const cases: [string, unknown][] = [
    ["github.event_name == 'push'", true],
    ["github.event_name == 'PUSH'", true],
    ["github.event_name != 'push' || github.ref == 'refs/heads/main'", true],
    ["startsWith(github.ref, 'refs/tags/')", false],
    ["contains(matrix.os, 'macos') && !false", true],
    ["(matrix.n > 2) && 'big' || 'small'", 'big'],
    ["format('refs/heads/{0}', 'main') == github.ref", true],
    ["always() && github.event_name == 'x'", false],
    ["'it''s'", "it's"],
    ["matrix['os']", 'macos-latest'],
    ['matrix.n == 3.0', true],
    ['null == 0', true],
  ];
  for (const [src, want] of cases) assert.equal(evaluate(src, ctx), want, src);
});

test('unknown values spread, unless the other side settles it', () => {
  assert.equal(evaluate("secrets.TOKEN == 'x'", ctx), UNKNOWN);
  assert.equal(evaluate('secrets.TOKEN && false', ctx), false);
  assert.equal(evaluate('false && secrets.TOKEN', ctx), false);
  assert.equal(evaluate('true || secrets.TOKEN', ctx), true);
  assert.equal(evaluate("inputs.os || 'ubuntu-latest'", ctx), 'ubuntu-latest');
  assert.equal(evaluate('!needs.a.outputs.b', ctx), UNKNOWN);
});

test('something we cannot read is unknown, never an exception', () => {
  for (const src of ['', '==', "'open", 'a b', '((', 'fromJSON(x)[0].y', '${{']) assert.equal(evaluate(src, ctx), UNKNOWN, src);
});

test('resolves text around an expression', () => {
  assert.equal(resolve('${{ matrix.os }}-${{ matrix.n }}', ctx), 'macos-latest-3');
  assert.equal(resolve('${{ matrix.n }}', ctx), 3);
  assert.equal(resolve('${{ secrets.X }}-a', ctx), UNKNOWN);
  assert.equal(resolve('plain', ctx), 'plain');
});

test('a job condition works with and without the braces', () => {
  assert.equal(condition(undefined, ctx), true);
  assert.equal(condition("github.event_name == 'release'", ctx), false);
  assert.equal(condition("${{ github.event_name == 'release' }}", ctx), false);
  assert.equal(condition(false, ctx), false);
});
