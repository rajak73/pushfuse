// Scan well-known projects on GitHub and print the numbers in docs/survey.md.
// Usage: node scripts/survey.mjs [owner/name ...]
// Without names it takes the projects that docs/survey.md already lists. It needs no token for up to 60 projects.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mapLimit } from '../src/github.ts';
import { fetchRepo } from '../src/remote.ts';
import { scan } from '../src/scan.ts';

export const surveyed = () =>
  [...readFileSync(resolve(import.meta.dirname, '../docs/survey.md'), 'utf8').matchAll(/^\| ([\w.-]+\/[\w.-]+) \| \d/gm)].map((m) => m[1]);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const names = process.argv.length > 2 ? process.argv.slice(2) : surveyed();
  const rows = (
    await mapLimit(names, 4, async (name) => {
      const { slug, repo, defaultBranch } = await fetchRepo(name, { token: process.env.GH_TOKEN });
      const { jobs, perPush } = scan(repo, {
        scenario: { branch: 'feature/example', defaultBranch, pullRequest: true },
        pushes: 1,
        gap: 5,
        repository: slug,
        publicRepo: true,
        asPrivate: true,
      });
      const hosted = jobs.filter((j) => !j.runner.selfHosted && !j.external);
      return {
        repo: slug,
        jobs: hosted.length,
        unlimited: hosted.filter((j) => !j.timeoutSet).length,
        keepsOld: hosted.some((j) => !j.cancelledByNewerPush),
        expected: perPush.expected,
        worst: perPush.worst,
      };
    })
  ).filter((r) => r.jobs > 0);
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
}
