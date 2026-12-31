import { appendFileSync, readFileSync } from 'node:fs';
import { CONFIG_FILE, ConfigError, DEFAULTS, parseConfig } from './config.ts';
import { DEFAULT_JOB_REQUESTS, type GateResult, gate } from './gate.ts';
import { GitHub } from './github.ts';
import { usd } from './limits.ts';

interface Event {
  number?: number;
  repository?: { private?: boolean; default_branch?: string };
  pull_request?: { number: number; head: { sha: string; ref: string; repo: { full_name: string } | null } };
}

const env = process.env;
const input = (name: string): string => (env[`INPUT_${name.toUpperCase()}`] ?? '').trim();
const escape = (s: string): string => s.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

function limit(name: string, fallback: number): number {
  const raw = input(name);
  if (!raw) return fallback;
  const n = Number(raw);
  if (!(n >= 0)) throw new ConfigError(`${name} should be a number, 0 or more`);
  return n;
}

function finish(result: GateResult, publicRepo: boolean, note = ''): void {
  const { usage, reason, limits } = result;
  const rows = [
    '| | Used | Limit |',
    '|---|---:|---:|',
    `| Pushes to this branch in an hour | ${usage.branchPushesLastHour} | ${Number.isFinite(limits.pushesPerHour) ? limits.pushesPerHour : 'none'} |`,
    ...(publicRepo
      ? []
      : [
          `| This branch in 24 hours | ${usd(usage.branchUsd)} | ${Number.isFinite(limits.usdPerBranchPerDay) ? usd(limits.usdPerBranchPerDay) : 'none'} |`,
          `| The repository in 24 hours | ${usd(usage.repoUsd)} | ${usd(limits.usdPerDay)} |`,
        ]),
  ];
  const title = reason ? 'Fuse blown' : 'Fuse holds';
  const partial = result.partial ? `\n\n${result.partial}` : '';
  const text = `### ${title}\n\n${reason ? `Stopped because ${reason}.\n\n` : ''}${rows.join('\n')}${partial}${note ? `\n\n${note}` : ''}\n`;
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `blown=${!!reason}\npartial=${!!result.partial}\n`);
}

async function main(): Promise<void> {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH!, 'utf8')) as Event;
  const slug = env.GITHUB_REPOSITORY!;
  const gh = new GitHub(slug, input('token'));

  // Read the limits from the default branch, so a branch cannot raise its own.
  const file = await gh.file(CONFIG_FILE);
  const config = file === undefined ? DEFAULTS : parseConfig(file);
  const limits = {
    pushesPerHour: limit('pushes-per-hour', config.limits.pushesPerHour),
    usdPerBranchPerDay: limit('usd-per-branch-per-day', config.limits.usdPerBranchPerDay),
    usdPerDay: limit('usd-per-day', config.limits.usdPerDay),
  };
  const maxJobRequests = limit('max-job-requests', DEFAULT_JOB_REQUESTS);
  if (!Number.isSafeInteger(maxJobRequests)) throw new ConfigError('max-job-requests should be a whole number, 0 or more');
  const publicRepo = event.repository?.private === false;
  const pr = event.pull_request;
  const result = await gate(gh, {
    branch: pr?.head.ref ?? env.GITHUB_REF_NAME!,
    headRepository: pr?.head.repo?.full_name ?? slug,
    sha: pr?.head.sha ?? env.GITHUB_SHA!,
    limits,
    maxJobRequests,
    // A pull request can come from a branch called "main" in a fork, and that one gets the full limits.
    defaultBranch: pr ? undefined : event.repository?.default_branch,
    publicRepo,
  });

  const label = input('override-label');
  if (result.reason && label && pr && (await gh.labels(pr.number)).includes(label)) {
    console.log(`::warning title=pushfuse::${escape(`Over the limit (${result.reason}), but the "${label}" label lets it through.`)}`);
    finish({ ...result, reason: undefined }, publicRepo, `Over the limit, and let through by the \`${label}\` label.`);
    return;
  }
  finish(result, publicRepo);
  if (result.reason) {
    const help = label && pr ? ` To run it anyway, add the "${label}" label and re-run this job.` : '';
    console.log(`::error title=Fuse blown::${escape(`Stopped because ${result.reason}.${help}`)}`);
    process.exitCode = 1;
  } else if (result.warning) console.log(`::warning title=pushfuse could not check::${escape(result.warning)}`);
  else console.log('Fuse holds.');
}

try {
  await main();
} catch (e) {
  const message = escape((e as Error).message);
  if (e instanceof ConfigError) {
    console.log(`::error title=pushfuse settings::${message}`);
    process.exitCode = 1;
  } else {
    // If GitHub is down or a permission is missing, let the build go on and say so.
    console.log(`::warning title=pushfuse could not check::${message}`);
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, 'blown=false\npartial=true\n');
  }
}
