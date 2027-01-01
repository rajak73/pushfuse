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
  /** 1 for the first attempt, higher for each re-run. */
  run_attempt?: number;
}

export interface Job {
  name: string;
  labels: string[];
  status: string;
  conclusion: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface RunList {
  /** Newest first, each run once. */
  runs: Run[];
  /** GitHub lists at most 1,000 runs for one search, so older ones may be missing. */
  truncated: boolean;
}

/** The user or organization that owns a repository and pays for its minutes. */
export interface Account {
  login: string;
  organization: boolean;
}

export interface IssueEvent {
  event: string;
  created_at: string;
  actor: { login: string; type: string } | null;
  label?: { name: string };
  /** Set when an app made the change, also when it acted for a person. */
  performed_via_github_app?: unknown;
}

/**
 * What kind of failure it was, which decides what the fuse does about it.
 * rate-limited: the token may make no more requests for now. forbidden: the token may not read this.
 * not-found: it does not exist, or the token may not see it. unavailable: no usable answer, or none at all.
 */
export type FailureKind = 'rate-limited' | 'forbidden' | 'not-found' | 'unavailable';

/** A request that GitHub refused or did not answer. `status` is 0 when no answer came. */
export class GitHubError extends Error {
  readonly status: number;
  readonly kind: FailureKind;
  /** When GitHub said to try again, in milliseconds since 1970. */
  readonly retryAt: number | undefined;
  /** The token scopes GitHub says it accepts for this request, when it refused one. */
  readonly scopes: string | undefined;
  constructor(status: number, message: string, more: { kind?: FailureKind; retryAt?: number; scopes?: string } = {}) {
    super(message);
    this.status = status;
    this.kind = more.kind ?? kindOf(status);
    this.retryAt = more.retryAt;
    this.scopes = more.scopes;
  }
}

const kindOf = (status: number): FailureKind =>
  status === 401 || status === 403 ? 'forbidden' : status === 404 ? 'not-found' : status === 429 ? 'rate-limited' : 'unavailable';

const TIMEOUT = 20_000;
/** A server error or a dropped connection is tried once more after this long. */
const RETRY_DELAY = 1_000;
/** A secondary rate limit is waited out once if it ends this soon. A longer one fails the request. */
const MAX_RETRY_WAIT = 10_000;
/** GitHub asks for at least a minute when a secondary limit comes without a retry-after header. */
const SECONDARY_WAIT = 60_000;
const MAX_RUN_PAGES = 10;

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
export const clock = (ms: number): string => `${new Date(ms).toISOString().slice(11, 16)} UTC`;

/** A header that holds a whole number, such as a count or a number of seconds. */
function wholeNumber(header: string | null): number | undefined {
  return header !== null && /^\d+$/.test(header.trim()) ? Number(header) : undefined;
}

/** The `message` of an error body, which is how GitHub tells a rate limit from a missing permission. */
async function messageOf(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: unknown };
    return typeof body.message === 'string' ? body.message.slice(0, 300) : '';
  } catch {
    return '';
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
  private reset: number | undefined;

  /** Requests left for this token, as GitHub last said. Never more than the last answer, minus what was used since. */
  get rateLimitRemaining(): number {
    return this.remaining;
  }

  /** When the rate limit starts again, in milliseconds since 1970, once GitHub has said. */
  get rateLimitReset(): number | undefined {
    return this.reset;
  }

  constructor(slug: string, token: string | undefined, base = process.env.GITHUB_API_URL ?? 'https://api.github.com') {
    this.slug = slug;
    this.token = token;
    this.base = base.replace(/\/$/, '');
  }

  /**
   * One request, tried a second time after a server error, a dropped connection or a short secondary rate limit.
   * Anything else that is not a success throws a GitHubError that says what kind of failure it was.
   * `path` is below this repository, or below the API root when `root` is set.
   */
  private async request(path: string, init: { method?: string; raw?: boolean; root?: boolean } = {}): Promise<Response> {
    const route = init.root ? path : `/repos/${this.slug}${path}`;
    const where = (init.root ? path.slice(1) : `${this.slug}${path}`).replace(/\?.*/, '');
    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${this.base}${route}`, {
          method: init.method ?? 'GET',
          headers: {
            accept: init.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
            'user-agent': 'pushfuse',
            'x-github-api-version': '2022-11-28',
            ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
          },
          signal: AbortSignal.timeout(TIMEOUT),
        });
      } catch (e) {
        if (attempt === 1) {
          await sleep(RETRY_DELAY);
          continue;
        }
        const why = (e as Error).name === 'TimeoutError' ? `no answer in ${TIMEOUT / 1000} seconds` : (e as Error).message;
        throw new GitHubError(0, `Could not reach GitHub for ${where}: ${why}`, { kind: 'unavailable' });
      }
      this.track(res.headers);
      if (res.ok) return res;
      const { error, retryIn } = await this.failure(res, where, !init.root);
      if (attempt === 1 && retryIn !== undefined) {
        await sleep(retryIn);
        continue;
      }
      throw error;
    }
  }

  private track(headers: Headers): void {
    const left = wholeNumber(headers.get('x-ratelimit-remaining'));
    this.remaining = Math.min(this.remaining - 1, left ?? Infinity);
    const reset = wholeNumber(headers.get('x-ratelimit-reset'));
    if (reset !== undefined) this.reset = reset * 1000;
  }

  /** Tell a used-up rate limit from a missing permission. GitHub answers 403 or 429 for both. */
  private async failure(res: Response, where: string, inRepo: boolean): Promise<{ error: GitHubError; retryIn?: number }> {
    const { status } = res;
    let message = '';
    if (status === 403 || status === 429) message = await messageOf(res);
    else await res.body?.cancel();
    const retryAfter = wholeNumber(res.headers.get('retry-after'));
    const primary = (status === 403 || status === 429) && wholeNumber(res.headers.get('x-ratelimit-remaining')) === 0;
    const secondary = !primary && (status === 429 || (status === 403 && (retryAfter !== undefined || /rate limit/i.test(message))));
    const prefix = `GitHub answered ${status} for ${where}`;

    if (primary || secondary) {
      const now = Date.now();
      const retryAt = retryAfter !== undefined ? now + retryAfter * 1000 : primary ? this.reset : now + SECONDARY_WAIT;
      const until = retryAt === undefined ? '' : ` until ${clock(retryAt)}`;
      const what = primary ? `the API rate limit for this token is used up${until}` : `a secondary rate limit is in force${until}`;
      const error = new GitHubError(status, `${prefix}: ${what}`, { kind: 'rate-limited', retryAt });
      const wait = secondary && retryAfter !== undefined ? retryAfter * 1000 : undefined;
      return { error, retryIn: wait !== undefined && wait <= MAX_RETRY_WAIT ? wait : undefined };
    }
    const scopes = res.headers.get('x-accepted-oauth-scopes')?.trim() || undefined;
    if (status === 401) return { error: new GitHubError(status, `${prefix}: the token was not accepted`, { scopes }) };
    if (status === 403 || status === 404) {
      const said = message ? `: ${message.replace(/\.?$/, '.')}` : '.';
      const hint = inRepo ? ' Check that the token can read this repository.' : '';
      return { error: new GitHubError(status, `${prefix}${said}${hint}`, { scopes }) };
    }
    return { error: new GitHubError(status, prefix), retryIn: status >= 500 ? RETRY_DELAY : undefined };
  }
  private async json<T>(path: string, root = false): Promise<T> {
    return (await this.request(path, { root })).json() as Promise<T>;
  }

  /** Who owns the repository, which is the account GitHub bills, and whether it is public. */
  async repository(): Promise<{ publicRepo: boolean; owner: Account }> {
    const repo = await this.json<{ private: boolean; owner?: { login?: string; type?: string } }>('');
    const login = repo.owner?.login ?? this.slug.split('/')[0]!;
    return { publicRepo: !repo.private, owner: { login, organization: repo.owner?.type === 'Organization' } };
  }

  async isPublic(): Promise<boolean> {
    return (await this.repository()).publicRepo;
  }

  /**
   * GitHub's billing usage report for one month of an account: a row for each day, product, SKU and repository.
   * Only an owner or billing manager may read it, with a classic token. The rows are returned as GitHub sent them.
   */
  async billingUsage(account: Account, year: number, month: number): Promise<unknown> {
    const kind = account.organization ? 'organizations' : 'users';
    return this.json(`/${kind}/${encodeURIComponent(account.login)}/settings/billing/usage?year=${year}&month=${month}`, true);
  }

  /** Newest first. GitHub returns at most 1,000 runs for one search. */
  async runsSince(since: Date, filter: { branch?: string } = {}): Promise<RunList> {
    const query = new URLSearchParams({ per_page: '100', created: `>=${since.toISOString().slice(0, 19)}Z` });
    if (filter.branch) query.set('branch', filter.branch);
    const byId = new Map<number, Run>();
    for (let page = 1; page <= MAX_RUN_PAGES; page++) {
      query.set('page', String(page));
      const { workflow_runs: runs } = await this.json<{ workflow_runs: Run[] }>(`/actions/runs?${query}`);
      // A run that starts while we read moves the others down a page, so one can come twice. Count it once.
      for (const run of runs) if (!byId.has(run.id)) byId.set(run.id, run);
      if (runs.length < 100) return { runs: [...byId.values()], truncated: false };
    }
    return { runs: [...byId.values()], truncated: true };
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

  /** Oldest first, or undefined when there are more than we read, because then the newest are missing. */
  async issueEvents(issue: number, maxPages = 10): Promise<IssueEvent[] | undefined> {
    const out: IssueEvent[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const events = await this.json<IssueEvent[]>(`/issues/${issue}/events?per_page=100&page=${page}`);
      out.push(...events);
      if (events.length < 100) return out;
    }
    return undefined;
  }

  /** "admin", "write", "read" or "none". GitHub reports the maintain role as "write" and triage as "read". */
  async permission(login: string): Promise<string> {
    return (await this.json<{ permission: string }>(`/collaborators/${encodeURIComponent(login)}/permission`)).permission;
  }

  /**
   * What a folder holds at a commit, or on the default branch without one. Folders carry the SHA of their whole
   * tree, so two equal answers mean every file below is the same. Empty when there is no such folder.
   */
  async folderId(path: string, ref?: string): Promise<string> {
    try {
      const entries = await this.json<{ type: string; path: string; sha: string }[] | { sha: string }>(
        `/contents/${path}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`,
      );
      return Array.isArray(entries) ? entries.map((e) => `${e.type} ${e.path} ${e.sha}`).sort().join('\n') : entries.sha;
    } catch (e) {
      if (e instanceof GitHubError && e.kind === 'not-found') return '';
      throw e;
    }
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
