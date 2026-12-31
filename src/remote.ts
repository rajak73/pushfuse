/**
 * Read the workflows of a repository on GitHub, without cloning it.
 * The page in docs/check runs this in the browser, so it uses nothing but fetch.
 */
import { type Repo, type Workflow, calledPath, parseRepo, parseWorkflow } from './workflow.ts';

export interface RemoteRepo {
  /** The name GitHub uses now, which differs from the one asked for when the repository has moved. */
  slug: string;
  defaultBranch: string;
  publicRepo: boolean;
  repo: Repo;
  /** Workflows that someone switched off on GitHub, so they never run. */
  disabled: string[];
}

export interface RemoteOptions {
  /** Only needed for private repositories, or to read more than 60 an hour. */
  token?: string;
  api?: string;
}

/** Its message is written for the person who asked, so it can be shown as it is. */
export class RemoteError extends Error {}

/** "owner/name" from what people paste: a name, or a link to any page of the repository. */
export function readSlug(text: string): string | undefined {
  const path = text.trim().replace(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)/i, '');
  const slug = path.split(/[?#]/)[0]!.split('/').slice(0, 2).join('/').replace(/\.git$/, '');
  return /^[\w-]+\/[\w.-]+$/.test(slug) ? slug : undefined;
}

const API = 'https://api.github.com';
const OWN = /^\.github\/workflows\/[^/]+\.ya?ml$/;
/** GitHub lets workflows call each other ten levels deep. */
const MAX_DEPTH = 10;

async function get(url: string, o: RemoteOptions, accept: string): Promise<Response> {
  const headers: Record<string, string> = o.token ? { accept, authorization: `Bearer ${o.token}` } : { accept };
  let res: Response;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new RemoteError('could not reach GitHub. Check your connection and try again.');
  }
  if (res.ok || res.status === 404) return res;
  await res.body?.cancel();
  if (res.headers.get('x-ratelimit-remaining') === '0') {
    const wait = Math.ceil((Number(res.headers.get('x-ratelimit-reset')) * 1000 - Date.now()) / 60_000);
    throw new RemoteError(`GitHub allows ${res.headers.get('x-ratelimit-limit')} lookups an hour from one place, and they are used up. Try again in ${wait > 1 ? `${wait} minutes` : 'a minute'}.`);
  }
  throw new RemoteError(`GitHub answered with an error (${res.status}). Try again later.`);
}

export async function fetchRepo(asked: string, o: RemoteOptions = {}): Promise<RemoteRepo> {
  const api = (path: string): Promise<Response> => get(`${o.api ?? API}/repos/${asked}${path}`, o, 'application/vnd.github+json');
  const list = async (): Promise<{ path: string; state: string; html_url: string }[]> => {
    const all = [];
    for (let page = 1; ; page++) {
      const res = await api(`/actions/workflows?per_page=100&page=${page}`);
      if (res.status === 404) throw new RemoteError(`GitHub does not show us a repository called ${asked}. It may be private, or spelled differently.`);
      const { workflows, total_count: total } = (await res.json()) as { workflows: { path: string; state: string; html_url: string }[]; total_count: number };
      all.push(...workflows);
      if (workflows.length === 0 || all.length >= total) return all;
    }
  };
  // Without a token we can only see public repositories, so there is no need to spend a second lookup on asking.
  const [listed, info] = await Promise.all([list(), o.token ? api('').then((r) => r.json() as Promise<{ private?: boolean }>) : undefined]);

  // GitHub also lists workflows of its own, such as the one that builds Pages.
  const own = listed.filter((w) => OWN.test(w.path));
  const [, slug = asked, defaultBranch = 'main'] = /^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/blob\/(.+)\/\.github\/workflows\/[^/]+$/.exec(own[0]?.html_url ?? '') ?? [];
  const active = own.filter((w) => w.state === 'active').map((w) => w.path).sort();
  // The files of public repositories do not count as lookups when we ask without a token. A private GitHub server has no such place.
  const reader = info?.private || (o.api ?? API) !== API ? o : {};
  const files = await Promise.all(active.map(async (path) => ({ path, text: await fetchFile(slug, path, 'HEAD', reader) })));
  // GitHub also lists workflows that only another branch has. Those are not found.
  const repo = parseRepo(files.filter((f): f is { path: string; text: string } => f.text !== undefined));
  repo.called = await fetchCalled(repo, reader);
  return { slug, defaultBranch, publicRepo: !info?.private, repo, disabled: own.filter((w) => w.state !== 'active').map((w) => w.path) };
}

/** One file, or undefined when it does not exist. Without a token this does not count as a lookup. */
async function fetchFile(slug: string, path: string, ref: string, o: RemoteOptions): Promise<string | undefined> {
  const file = path.split('/').map(encodeURIComponent).join('/');
  const url = o.token
    ? `${o.api ?? API}/repos/${slug}/contents/${file}?ref=${encodeURIComponent(ref)}`
    : `https://raw.githubusercontent.com/${slug}/${ref.split('/').map(encodeURIComponent).join('/')}/${file}`;
  const res = await get(url, o, 'application/vnd.github.raw+json');
  return res.ok ? res.text() : undefined;
}

/** The workflows in other repositories that these ones call. One that we cannot read is left out, and stays a guess. */
async function fetchCalled(repo: Repo, o: RemoteOptions): Promise<Workflow[]> {
  const found = new Map<string, Workflow | undefined>();
  const read = async (uses: string): Promise<Workflow | undefined> => {
    const [, slug, path, ref] = /^([\w-]+\/[\w.-]+)\/(\.github\/workflows\/[^/@]+)@(.+)$/.exec(uses) ?? [];
    try {
      const text = slug && (await fetchFile(slug, path!, ref!, o));
      return text ? parseWorkflow(uses, text) : undefined;
    } catch {
      return undefined;
    }
  };
  let level = repo.workflows;
  for (let depth = 1; depth < MAX_DEPTH && level.length > 0; depth++) {
    const uses = level.flatMap((wf) => Object.values(wf.jobs).flatMap((job) => (typeof job.uses === 'string' ? [calledPath(wf.path, job.uses)] : [])));
    const fresh = [...new Set(uses)].filter((u) => !u.startsWith('.github/') && !found.has(u));
    level = [];
    for (const [i, wf] of (await Promise.all(fresh.map(read))).entries()) {
      found.set(fresh[i]!, wf);
      if (wf) level.push(wf);
    }
  }
  return [...found.values()].filter((wf) => wf !== undefined);
}
