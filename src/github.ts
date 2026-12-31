import { execFileSync } from 'node:child_process';
import { type Durations, plainName } from './estimate.ts';
import { billedMinutes, priceRunner } from './pricing.ts';

export interface Run {
  id: number;
  name: string;
  path: string;
  head_branch: string | null;
  head_sha: string;
  event: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  updated_at: string;
  html_url: string;
  actor: { login: string } | null;
  head_repository: { full_name: string } | null;
}

export interface Job {
  name: string;
  labels: string[];
  status: string;
  conclusion: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export class GitHubError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function findToken(env: NodeJS.ProcessEnv): string | undefined {
  if (env.GITHUB_TOKEN || env.GH_TOKEN) return env.GITHUB_TOKEN || env.GH_TOKEN;
  try {
    return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined;
  } catch {
    return undefined;
  }
}

export class GitHub {
  private readonly slug: string;
  private readonly token: string | undefined;
  private readonly base: string;
  private remaining = Infinity;

  get rateLimitRemaining(): number {
    return this.remaining;
  }

  constructor(slug: string, token: string | undefined, base = process.env.GITHUB_API_URL ?? 'https://api.github.com') {
    this.slug = slug;
    this.token = token;
    this.base = base.replace(/\/$/, '');
  }

  private async request(path: string, init: { method?: string; raw?: boolean } = {}): Promise<Response> {
    const res = await fetch(`${this.base}/repos/${this.slug}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        accept: init.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'user-agent': 'pushfuse',
        'x-github-api-version': '2022-11-28',
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      signal: AbortSignal.timeout(20_000),
    });
    const left = res.headers.get('x-ratelimit-remaining');
    this.remaining = Math.min(this.remaining - 1, left && /^\d+$/.test(left) ? Number(left) : Infinity);
    if (!res.ok) {
      await res.body?.cancel();
      const hint = res.status === 404 || res.status === 401 || res.status === 403 ? ' (check that the token can read this repository)' : '';
      throw new GitHubError(res.status, `GitHub answered ${res.status} for ${this.slug}${path.split('?')[0]}${hint}`);
    }
    return res;
  }
  private async json<T>(path: string): Promise<T> {
    return (await this.request(path)).json() as Promise<T>;
  }

  async isPublic(): Promise<boolean> {
    return !(await this.json<{ private: boolean }>('')).private;
  }

  /** Newest first. GitHub returns at most 1,000 runs for one search. */
  async runsSince(since: Date, filter: { branch?: string } = {}): Promise<Run[]> {
    const query = new URLSearchParams({ per_page: '100', created: `>=${since.toISOString().slice(0, 19)}Z` });
    if (filter.branch) query.set('branch', filter.branch);
    const out: Run[] = [];
    for (let page = 1; page <= 10; page++) {
      query.set('page', String(page));
      const { workflow_runs: runs } = await this.json<{ workflow_runs: Run[] }>(`/actions/runs?${query}`);
      out.push(...runs);
      if (runs.length < 100) break;
    }
    return out;
  }

  /**
   * Every run that has not finished. GitHub's status filter lags: a run on its way from queued to running can be
   * missing from both lists. So look at the newest runs without a filter too, and trust what that says.
   */
  async activeRuns(): Promise<Run[]> {
    const page = async (query: string): Promise<Run[]> =>
      (await this.json<{ workflow_runs: Run[] }>(`/actions/runs?per_page=100${query}`)).workflow_runs;
    const lists = await Promise.all([
      ...['queued', 'in_progress', 'waiting', 'pending', 'requested'].map((status) => page(`&status=${status}`)),
      ...[3, 2, 1].map((n) => page(`&page=${n}`)),
    ]);
    const byId = new Map(lists.flat().map((run) => [run.id, run]));
    return [...byId.values()].filter((run) => run.status !== 'completed').sort((a, b) => b.id - a.id);
  }

  /** Include every attempt, because re-runs are billed too. */
  async jobPage(runId: number, page: number): Promise<{ jobs: Job[]; more: boolean }> {
    const { jobs, total_count } = await this.json<{ jobs: Job[]; total_count?: number }>(
      `/actions/runs/${runId}/jobs?filter=all&per_page=100&page=${page}`,
    );
    return { jobs, more: jobs.length === 100 && (total_count === undefined || page * 100 < total_count) };
  }

  async jobs(runId: number): Promise<Job[]> {
    const out: Job[] = [];
    for (let page = 1; page <= 10; page++) {
      const { jobs, more } = await this.jobPage(runId, page);
      out.push(...jobs);
      if (!more) break;
    }
    return out;
  }

  async cancel(runId: number): Promise<void> {
    try {
      await (await this.request(`/actions/runs/${runId}/cancel`, { method: 'POST' })).body?.cancel();
    } catch (e) {
      // 409: it finished before we got to it.
      if (!(e instanceof GitHubError && e.status === 409)) throw e;
    }
  }

  async labels(issue: number): Promise<string[]> {
    return (await this.json<{ name: string }[]>(`/issues/${issue}/labels?per_page=100`)).map((l) => l.name);
  }

  /** A file on the default branch, or undefined when there is none. */
  async file(path: string): Promise<string | undefined> {
    try {
      return await (await this.request(`/contents/${path}`, { raw: true })).text();
    } catch (e) {
      if (e instanceof GitHubError && e.status === 404) return undefined;
      throw e;
    }
  }
}

export interface Bill {
  minutes: number;
  usd: number;
}

const minutesBetween = (from: string, to: number): number => (to - Date.parse(from)) / 60_000;

/** What GitHub bills for a job. A job that is still running is billed up to now. */
export function billJob(job: Job, publicRepo: boolean, now: number): Bill {
  if (!job.started_at || job.conclusion === 'skipped' || job.status === 'queued' || job.labels.length === 0) return { minutes: 0, usd: 0 };
  const runner = priceRunner(job.labels);
  const end = job.completed_at ? Date.parse(job.completed_at) : now;
  const minutes = billedMinutes(Math.max(minutesBetween(job.started_at, end), 1 / 60));
  return { minutes: runner.selfHosted ? 0 : minutes, usd: publicRepo && runner.standard ? 0 : minutes * runner.usdPerMinute };
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i]!);
    }),
  );
  return out;
}

/** Average and longest time per job, from runs that finished. */
export function learnDurations(runs: { run: Run; jobs: Job[] }[]): Durations {
  const out: Durations = {};
  for (const { run, jobs } of runs) {
    for (const j of jobs) {
      if (!j.started_at || !j.completed_at || (j.conclusion !== 'success' && j.conclusion !== 'failure')) continue;
      const minutes = Math.max(0, minutesBetween(j.started_at, Date.parse(j.completed_at)));
      const key = `${run.path.split('@')[0]}::${plainName(j.name)}`;
      const d = (out[key] ??= { average: 0, longest: 0, runs: 0 });
      d.average = (d.average * d.runs + minutes) / (d.runs + 1);
      d.longest = Math.max(d.longest, minutes);
      d.runs++;
    }
  }
  return out;
}
