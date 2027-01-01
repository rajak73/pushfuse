import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { TestContext } from 'node:test';
import type { Job, Run } from '../src/github.ts';
import { type Workflow, parseWorkflow } from '../src/workflow.ts';

export const CLI = resolve(import.meta.dirname, '../dist/pushfuse.js');
export const ACTION = resolve(import.meta.dirname, '../dist/action.js');

export const wf = (text: string, name = 'ci.yml'): Workflow => parseWorkflow(`.github/workflows/${name}`, text);

export function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'pushfuse-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function write(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

/** The surrounding shell may itself belong to an agent or to CI, so start from a clean environment. */
export const cleanEnv = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  PATH: process.env.PATH,
  HOME: tmpdir(),
  NO_COLOR: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
  ...extra,
});

export interface Result {
  code: number;
  out: string;
  err: string;
}

export const run = (cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): Promise<Result> =>
  new Promise((done) => {
    execFile(cmd, args, { cwd, env: cleanEnv(env) }, (e, out, err) => done({ code: e ? Number(e.code ?? 1) : 0, out, err }));
  });

export const cli = (args: string[], cwd: string, env: NodeJS.ProcessEnv = {}): Promise<Result> =>
  run(process.execPath, [CLI, ...args], cwd, env);

/** A repository with a bare remote next to it, one commit on main, and the given workflow. */
export function gitRepo(t: TestContext, files: Record<string, string>): { work: string; git: (...a: string[]) => string } {
  const root = tempDir(t);
  const work = join(root, 'work');
  mkdirSync(work);
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: work, encoding: 'utf8', env: cleanEnv(), stdio: 'pipe' });
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(root, 'remote.git')], { env: cleanEnv() });
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', join(root, 'remote.git'));
  write(work, files);
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  git('push', '-q', '-u', 'origin', 'main');
  return { work, git };
}

export type Reply = { status?: number; headers?: Record<string, string>; body: unknown };
export type Route = (url: URL, method: string) => Reply | undefined;

/** A stand-in for api.github.com. */
export async function fakeGitHub(t: TestContext, route: Route): Promise<{ url: string; calls: string[] }> {
  const calls: string[] = [];
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    calls.push(`${req.method} ${url.pathname}`);
    const hit = route(url, req.method!) ?? { status: 404, body: { message: 'Not Found' } };
    res.writeHead(hit.status ?? 200, { 'content-type': 'application/json', ...hit.headers });
    res.end(typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls };
}

// A repository called me/app on the fake GitHub, for the action and the report.

/** One clock for every test in a file. With two, a job of 10 minutes can last a millisecond longer, and is billed as 11. */
export const NOW = Date.now();
export const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();

export const makeRun = (id: number, minutesAgo: number, extra: Partial<Run> = {}): Run => ({
  id,
  name: 'CI',
  path: '.github/workflows/ci.yml',
  head_branch: 'feature/x',
  head_sha: `sha${id}`,
  event: 'push',
  status: 'completed',
  conclusion: 'success',
  created_at: ago(minutesAgo),
  updated_at: ago(0),
  html_url: '',
  actor: { login: 'bot' },
  head_repository: { full_name: 'me/app' },
  ...extra,
});

export const makeJob = (start: number, minutes: number, extra: Partial<Job> = {}): Job => ({
  name: 'test',
  labels: ['ubuntu-latest'],
  status: 'completed',
  conclusion: 'success',
  started_at: ago(start),
  completed_at: ago(start - minutes),
  ...extra,
});

/** A .github folder, the same on every branch unless `branch` says what it holds on the one being checked. */
export const dotGithub = (branch?: string): Route => (url) => {
  if (url.pathname !== '/repos/me/app/contents/.github') return undefined;
  const sha = url.searchParams.has('ref') && branch !== undefined ? branch : 'tree-on-main';
  return { body: [{ type: 'dir', path: '.github/workflows', sha }] };
};

/**
 * The run list, paged like GitHub's, and the jobs of each run. `more` answers first. The branch has the default
 * branch's workflows, as most do, so its inputs count.
 */
export function routes(runs: Run[], jobs: Record<number, Job[]>, more: Route = () => undefined): Route {
  const workflows = dotGithub();
  return (url, method) => {
    const hit = more(url, method) ?? workflows(url, method);
    if (hit) return hit;
    if (url.pathname === '/repos/me/app') return { body: { private: true } };
    if (url.pathname === '/repos/me/app/actions/runs') {
      const status = url.searchParams.get('status');
      const list = status ? runs.filter((r) => r.status === status) : runs;
      const page = Number(url.searchParams.get('page') ?? 1);
      return { body: { workflow_runs: list.slice((page - 1) * 100, page * 100) } };
    }
    const id = /\/actions\/runs\/(\d+)\/jobs$/.exec(url.pathname)?.[1];
    return id ? { body: { jobs: jobs[Number(id)] ?? [] } } : undefined;
  };
}

export const jobCalls = (calls: string[]): string[] => calls.filter((call) => call.endsWith('/jobs'));

export interface ActionResult extends Result {
  calls: string[];
  summary: string;
  output: string;
  /** The outputs the action set, by name. */
  outputs: Record<string, string>;
}

/** Run the built action against the fake GitHub, as a run on the branch feature/x of me/app. */
export async function runAction(t: TestContext, route: Route, inputs: Record<string, string> = {}, event: object = {}, extraEnv: NodeJS.ProcessEnv = {}): Promise<ActionResult> {
  const { url, calls } = await fakeGitHub(t, route);
  const dir = tempDir(t);
  write(dir, { 'event.json': JSON.stringify({ repository: { private: true }, ...event }), summary: '', output: '' });
  const env: NodeJS.ProcessEnv = {
    GITHUB_API_URL: url,
    GITHUB_REPOSITORY: 'me/app',
    GITHUB_REF: 'refs/heads/feature/x',
    GITHUB_REF_NAME: 'feature/x',
    GITHUB_SHA: 'sha1',
    GITHUB_EVENT_PATH: join(dir, 'event.json'),
    GITHUB_STEP_SUMMARY: join(dir, 'summary'),
    GITHUB_OUTPUT: join(dir, 'output'),
    ...extraEnv,
  };
  for (const [k, v] of Object.entries({ token: 't', 'override-label': 'pushfuse-override', ...inputs })) env[`INPUT_${k.toUpperCase()}`] = v;
  const result = await run(process.execPath, [ACTION], dir, env);
  const output = readFileSync(join(dir, 'output'), 'utf8');
  const outputs = Object.fromEntries(output.split('\n').filter(Boolean).map((line) => line.split('=', 2) as [string, string]));
  return { ...result, calls, summary: readFileSync(join(dir, 'summary'), 'utf8'), output, outputs };
}
