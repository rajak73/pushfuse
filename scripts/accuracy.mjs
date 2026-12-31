// Compare what pushfuse predicts with the jobs GitHub really ran, for recent pull requests of public projects.
// Usage: GH_TOKEN=... node scripts/accuracy.mjs <pull requests per project> <out.json> [owner/name ...]
// Without names it takes the projects in docs/survey.md. It only reads, and stays below the 900 requests a minute that GitHub allows.
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { mapLimit } from '../src/github.ts';
import { fetchRepo } from '../src/remote.ts';
import { normaliseOn } from '../src/triggers.ts';
import { jobsForPush } from '../src/workflow.ts';
import { surveyed } from './survey.mjs';

const wanted = Number(process.argv[2] ?? 2);
const projects = process.argv.length > 4 ? process.argv.slice(4) : surveyed();
const MAX_AGE_DAYS = 30;
const MS_BETWEEN_REQUESTS = 75;

let free = 0;
async function api(path) {
  free = Math.max(Date.now(), free + MS_BETWEEN_REQUESTS);
  await sleep(free - Date.now());
  const res = await fetch(`https://api.github.com/repos/${path}`, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'pushfuse', authorization: `Bearer ${process.env.GH_TOKEN}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${res.status} for ${path}`);
  return res.json();
}

const skipped = {};
const skip = (why) => {
  skipped[why] = (skipped[why] ?? 0) + 1;
};
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

async function comparePull({ slug, repo, defaultBranch }, pr) {
  if (Date.now() - Date.parse(pr.updated_at) > MAX_AGE_DAYS * 864e5) return skip('older than a month');
  // pushfuse asks what happens when a person pushes. Many workflows treat bots differently.
  if (pr.user?.type === 'Bot') return skip('made by a bot');
  const { workflow_runs: all } = await api(`${slug}/actions/runs?head_sha=${pr.head.sha}&event=pull_request&per_page=100`);
  // Closing or labelling a pull request starts other runs for the same commit. Keep the first run of each workflow.
  const first = new Map();
  for (const run of all.sort((a, b) => a.id - b.id)) if (!first.has(run.path)) first.set(run.path, run);
  const runs = [...first.values()];
  if (runs.length === 0) return skip('no runs');
  if (runs.some((r) => r.conclusion === 'action_required' || r.status !== 'completed')) return skip('waiting or still running');
  // Jobs behind a failed or cancelled job never start, and then the count says nothing about our prediction.
  if (runs.some((r) => r.conclusion !== 'success' && r.conclusion !== 'skipped')) return skip('a run failed or was cancelled');
  const files = (await api(`${slug}/pulls/${pr.number}/files?per_page=100`)).map((f) => f.filename);
  if (files.length === 100) return skip('more than 99 files');
  if (files.some((f) => f.startsWith('.github/'))) return skip('changes .github');
  // We read the workflows as they are today, and the run used the ones of its own day.
  const started = runs.map((r) => r.created_at).sort()[0];
  if ((await api(`${slug}/commits?path=.github&since=${started}&per_page=1`)).length > 0) return skip('.github changed after the run');

  const actual = {};
  await mapLimit(runs, 4, async (run) => {
    const file = run.path.split('@')[0];
    // Some workflows only start when a pull request is opened, labelled or closed, and not when someone pushes to it.
    const types = normaliseOn(repo.workflows.find((w) => w.path === file)?.on).pull_request?.types;
    if (types && ![types].flat().includes('synchronize')) return;
    const jobs = [];
    for (let page = 1; page <= 20; page++) {
      const part = (await api(`${slug}/actions/runs/${run.id}/jobs?filter=latest&per_page=100&page=${page}`)).jobs;
      jobs.push(...part);
      if (part.length < 100) break;
    }
    // Some tools add their own check to the list. It has no runner labels, because no machine runs it.
    const ran = jobs.filter((j) => j.conclusion !== 'skipped' && j.labels.length > 0).length;
    if (ran) actual[file] = ran;
  });

  const scenario = { branch: pr.head.ref === defaultBranch ? 'from-a-fork' : pr.head.ref, defaultBranch, pullRequest: true, prFiles: files };
  const plan = jobsForPush(repo, scenario, { repository: slug, publicRepo: true, fork: pr.head.repo?.full_name !== slug }).filter((j) => j.event === 'pull_request');
  const predicted = {};
  for (const j of plan) predicted[j.startedBy] = (predicted[j.startedBy] ?? 0) + 1;
  return {
    slug,
    pr: pr.number,
    actual,
    predicted,
    sure: !plan.some((j) => j.maybe || j.open || j.external),
    fewest: plan.filter((j) => !j.maybe).length,
    most: plan.some((j) => j.open || j.external) ? null : plan.length,
  };
}

let failed = 0;
const results = (
  await mapLimit(projects, 10, async (name) => {
    try {
      const project = await fetchRepo(name, { token: process.env.GH_TOKEN });
      const pulls = await api(`${project.slug}/pulls?state=all&base=${encodeURIComponent(project.defaultBranch)}&sort=updated&direction=desc&per_page=30`);
      const out = [];
      for (const pr of pulls) {
        if (out.length >= wanted) break;
        const r = await comparePull(project, pr);
        if (r) out.push(r);
      }
      return out;
    } catch (e) {
      failed++;
      console.error(`${name}: ${e.message}`);
      return [];
    }
  })
).flat();

for (const r of results) {
  const files = [...new Set([...Object.keys(r.actual), ...Object.keys(r.predicted)])].filter((f) => (r.actual[f] ?? 0) !== (r.predicted[f] ?? 0));
  const why = files.map((f) => `${f.split('/').pop()} ${r.predicted[f] ?? 0}→${r.actual[f] ?? 0}`).join(', ');
  console.log(`${r.slug}#${r.pr}: predicted ${r.sure ? '' : `${r.fewest} to ${r.most ?? 'more than'} `}${sum(r.predicted)}, ran ${sum(r.actual)}${why ? `  [${why}]` : ''}`);
}
const right = (list) => list.filter((r) => sum(r.actual) === sum(r.predicted)).length;
const sure = results.filter((r) => r.sure);
const unsure = results.filter((r) => !r.sure);
const inside = unsure.filter((r) => sum(r.actual) >= r.fewest && sum(r.actual) <= (r.most ?? Infinity)).length;
console.log(`\n${results.length} pull requests from ${new Set(results.map((r) => r.slug)).size} projects`);
console.log(`Exact number given: ${sure.length}, right: ${right(sure)}`);
console.log(`Range given: ${unsure.length}, inside the range: ${inside}, most likely number right: ${right(unsure)}`);
console.log('Left out:', skipped, failed ? `and ${failed} projects that could not be read` : '');
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(results, null, 1));
