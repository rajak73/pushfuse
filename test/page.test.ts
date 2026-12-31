import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
// @ts-expect-error a plain script without types
import { renderPage } from '../scripts/page.mjs';

const read = (name: string): string => readFileSync(new URL(`../docs/${name}`, import.meta.url), 'utf8');

test('the README repeats the numbers in docs/accuracy.md', () => {
  const rows = [...read('accuracy.md').matchAll(/^\| [^|]+ \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \|$/gm)].map((m) => m.slice(1).map(Number));
  assert.equal(rows.length, 2);
  const [pulls, plain, right, ranges, inside] = [0, 1, 2, 3, 4].map((i) => rows[0]![i]! + rows[1]![i]!);
  const readme = read('../README.md');
  assert.equal(plain! + ranges!, pulls);
  assert.equal(inside, ranges); // The README says "always fitted".
  assert.ok(readme.includes(`on ${pulls} recent pull requests`));
  assert.ok(readme.includes(`For ${plain} of them pushfuse gave one number, and ${right} were right. For the other ${ranges} `));
  assert.ok(read('check/index.html').includes(`on ${pulls} pull requests`));
});

test('the survey page shows the numbers in docs/survey.md', () => {
  const page = read('index.html');
  const survey = read('survey.md');
  assert.ok(renderPage(page, survey) === page, 'docs/index.html is out of date: run "npm run page" and commit the result');
  assert.equal(page.split('<tr id=').length - 1, 39);

  // The sentences on the page are written by hand, so check their numbers too.
  const result = (label: string): string => survey.split(`- ${label}: `)[1]!.split('\n')[0]!;
  const count = (label: string): string => result(label).split(' ')[0]!;
  assert.ok(page.includes(`<h1>${result('At least one job without a time limit')} `));
  assert.ok(page.includes(`In ${count('No job with a time limit at all')} of them, no job`));
  assert.ok(page.includes(`In ${count('Some runs keep going after a newer push')} of the 39 projects`));
  const [jobs, usd] = result('Middle value for one push').split(' jobs, ');
  assert.ok(page.includes(`starts ${jobs} jobs for one push`));
  assert.ok(page.includes(`is ${usd!.split(' ')[0]} for that one push`));
});
