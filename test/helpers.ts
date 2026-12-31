import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { TestContext } from 'node:test';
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

export type Route = (url: URL, method: string) => { status?: number; headers?: Record<string, string>; body: unknown } | undefined;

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
