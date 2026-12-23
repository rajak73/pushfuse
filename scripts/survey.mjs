// Scan a folder of cloned repositories and print the numbers in docs/survey.md.
// Usage: npm run build && node scripts/survey.mjs <folder with owner_name clones>
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? '.');
const cli = resolve(import.meta.dirname, '../dist/pushfuse.js');
const rows = [];
for (const name of readdirSync(root).filter((n) => n.includes('_')).sort()) {
  const cwd = join(root, name);
  const r = JSON.parse(execFileSync(process.execPath, [cli, 'scan', '--json'], { cwd, encoding: 'utf8', maxBuffer: 64 << 20 }));
  const hosted = r.jobs.filter((j) => !j.runner.selfHosted && !j.external);
  if (hosted.length === 0) continue;
  rows.push({
    repo: name.replace('_', '/'),
    jobs: hosted.length,
    unlimited: hosted.filter((j) => !j.timeoutSet).length,
    keepsOld: hosted.some((j) => !j.cancelledByNewerPush),
    expected: r.perPush.expected,
    worst: r.perPush.worst,
  });
}
rows.sort((a, b) => b.worst - a.worst);
const share = (n) => `${n} of ${rows.length}`;
const mid = (key) => rows.map((r) => r[key]).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
console.log(`- Repositories where a push to a pull request starts hosted jobs: ${rows.length}`);
console.log(`- At least one job without a time limit: ${share(rows.filter((r) => r.unlimited).length)}`);
console.log(`- No job with a time limit at all: ${share(rows.filter((r) => r.unlimited === r.jobs).length)}`);
console.log(`- Some runs keep going after a newer push: ${share(rows.filter((r) => r.keepsOld).length)}`);
console.log(`- Middle value for one push: ${mid('jobs')} jobs, $${mid('worst').toFixed(2)} at worst\n`);
console.log('| Repository | Jobs per push | Without a time limit | At 5 minutes a job | If every job hangs |\n|---|---:|---:|---:|---:|');
for (const r of rows) console.log(`| ${r.repo} | ${r.jobs} | ${r.unlimited} | $${r.expected.toFixed(2)} | $${r.worst.toFixed(2)} |`);
