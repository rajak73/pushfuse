/// <reference lib="dom" />
/** The page in docs/check. It runs `pushfuse scan` in the browser. */
import { usd } from '@pushfuse/core/money';
import { PRICE_LIST } from '@pushfuse/core/pricing';
import { worstCost } from './estimate.ts';
import { RemoteError, fetchRepo, readSlug } from './remote.ts';
import { type Finding, type ScanResult, countJobs, scan } from './scan.ts';
import { type Repo, parseRepo } from './workflow.ts';

interface Subject {
  repo: Repo;
  /** Empty when the workflows were pasted or picked. */
  slug: string;
  defaultBranch: string;
  disabled: string[];
}

type Child = Node | string | false | undefined;

/** Everything on the page that comes from a repository goes through here, as text and never as HTML. */
function el(tag: string, attributes: Record<string, string> = {}, ...children: Child[]): HTMLElement {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children.filter((c): c is Node | string => typeof c === 'string' || c instanceof Node));
  return node;
}

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const form = byId<HTMLFormElement>('form');
const input = byId<HTMLInputElement>('repo');
const button = byId<HTMLButtonElement>('go');
const status = byId('status');
const result = byId('result');
const minutes = byId<HTMLInputElement>('minutes');
const pushes = byId<HTMLInputElement>('pushes');

let subject: Subject | undefined;
/** Only the newest request may change the page, so a slow answer cannot replace a later one. */
let turn = 0;

function say(message: string, bad = false): void {
  status.textContent = message;
  status.classList.toggle('bad', bad);
}

async function check(text: string, remember = true): Promise<void> {
  const mine = ++turn;
  const slug = readSlug(text);
  result.hidden = true;
  if (!slug) {
    say('Write it as owner/name, for example vuejs/core. A link to the repository works too.', true);
    return;
  }
  input.value = slug;
  button.disabled = true;
  say(`Reading the workflows of ${slug}…`);
  try {
    const found = await fetchRepo(slug);
    if (mine !== turn) return;
    if (remember) history.pushState(null, '', `?repo=${found.slug}`);
    show({ repo: found.repo, slug: found.slug, defaultBranch: found.defaultBranch, disabled: found.disabled });
  } catch (e) {
    if (mine !== turn) return;
    say(e instanceof RemoteError ? e.message : `Something went wrong: ${(e as Error).message}`, true);
  } finally {
    if (mine === turn) button.disabled = false;
  }
}

function show(next: Subject): void {
  subject = next;
  if (next.repo.workflows.length === 0 && next.repo.errors.length === 0) {
    result.hidden = true;
    say(next.slug ? `No workflows run in ${next.slug}, so a push there starts nothing.` : 'There is no workflow in that text.');
    return;
  }
  say('');
  draw();
  result.hidden = false;
}

const atLeast = (field: HTMLInputElement, fallback: number): number => {
  const n = Number(field.value);
  return field.value.trim() !== '' && n >= 1 ? n : fallback;
};

/** Work out the numbers again, which is quick enough to do on every key press. */
function draw(): void {
  if (!subject) return;
  const { repo, slug, defaultBranch, disabled } = subject;
  const options = {
    scenario: { branch: 'feature/example', defaultBranch, pullRequest: true },
    pushes: atLeast(pushes, 50),
    gap: 5,
    publicRepo: slug !== '',
    asPrivate: true,
    assumeMinutes: atLeast(minutes, 5),
    repository: slug || undefined,
  };
  const found = scan(repo, options);
  const { text, notes } = countJobs(found.jobs);

  byId('name').textContent = slug || 'Your workflow files';
  byId('jobs').textContent = found.jobs.length ? `One push to a pull request starts ${text}.` : 'A push to a pull request starts no jobs here.';
  if (disabled.length) notes.push(`${disabled.length} workflow${disabled.length === 1 ? ' is' : 's are'} switched off on GitHub, so not counted.`);
  for (const e of repo.errors) notes.push(`We could not read ${e.path || 'the file'}: ${e.message}`);
  byId('notes').replaceChildren(...notes.map((note) => el('p', { class: 'soft' }, note)));
  byId('costs').hidden = found.jobs.length === 0;

  byId('usual').textContent = usd(found.perPush.expected);
  byId('worst').textContent = usd(found.perPush.worst);
  byId('day').textContent = usd(found.agentDay.expected);
  byId('day-worst').textContent = `up to ${usd(found.agentDay.worst)} if jobs hang`;
  byId('free').textContent = slug
    ? `${slug} is public, and standard runners are free there. The dollars show what a private repository with the same workflows would pay.`
    : 'The dollars are for a private repository, before the usage that your plan includes.';

  byId('rows').replaceChildren(...rows(found));
  byId('table').hidden = found.jobs.length === 0;
  const advice = found.findings.filter((f) => f.rule !== 'no-timeout'); // The table has those.
  byId('advice').replaceChildren(...[...Map.groupBy(advice, (f) => f.problem)].map(([problem, list]) => line(problem, list)));
  byId('more').hidden = advice.length === 0;
  byId('fix').hidden = !found.findings.some((f) => f.fixable);
  byId('share').hidden = slug === '';
}

/** One problem, with every place that has it. */
function line(problem: string, list: Finding[]): HTMLElement {
  const cost = list.reduce((sum, f) => sum + (f.usd ?? 0), 0);
  const places = list.map((f) => f.where).join(', ');
  return el('li', {}, `${problem[0]!.toUpperCase()}${problem.slice(1)}${cost ? ` (${usd(cost)})` : ''}. `, el('span', { class: 'soft' }, places));
}

/** One row for each workflow that the push starts, with the most expensive first. */
function rows({ jobs }: ScanResult): HTMLElement[] {
  const groups = [...Map.groupBy(jobs, (j) => j.startedBy)].map(([path, list]) => {
    const billed = list.filter((j) => !j.runner.selfHosted);
    return { path, jobs: list.length, open: billed.filter((j) => !j.timeoutSet && !j.external).length, worst: worstCost(list, {}) };
  });
  const most = Math.max(...groups.map((g) => g.jobs));
  const bar = (kind: string, n: number): Child => n > 0 && el('i', { class: kind, style: `width:${(n / most) * 100}%` });
  return groups
    .sort((a, b) => b.worst - a.worst || b.jobs - a.jobs)
    .map((g) =>
      el('tr', {},
        el('th', { scope: 'row' }, g.path.replace('.github/workflows/', '')),
        el('td', { class: 'bar', 'aria-hidden': 'true' }, el('span', {}, bar('open', g.open), bar('set', g.jobs - g.open))),
        el('td', {}, String(g.jobs)),
        el('td', {}, String(g.open)),
        el('td', {}, usd(g.worst)),
      ),
    );
}

function readFiles(files: { path: string; text: string }[]): void {
  turn++;
  button.disabled = false;
  history.replaceState(null, '', location.pathname);
  show({ repo: parseRepo(files), slug: '', defaultBranch: 'main', disabled: [] });
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  void check(input.value);
});
document.addEventListener('click', (e) => {
  const link = (e.target as Element).closest<HTMLAnchorElement>('a[data-try]');
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  void check(link.dataset.try!);
});
for (const field of [minutes, pushes]) field.addEventListener('input', draw);

byId('paste-go').addEventListener('click', () => {
  const text = byId<HTMLTextAreaElement>('paste').value;
  if (text.trim()) readFiles([{ path: '.github/workflows/pasted.yml', text }]);
  else say('Paste a workflow file first.', true);
});
byId<HTMLInputElement>('files').addEventListener('change', async (e) => {
  const picked = [...((e.target as HTMLInputElement).files ?? [])];
  if (picked.length) readFiles(await Promise.all(picked.map(async (f) => ({ path: `.github/workflows/${f.name}`, text: await f.text() }))));
});
byId('copy').addEventListener('click', async (e) => {
  const copied = await navigator.clipboard.writeText(location.href).then(() => true, () => false);
  (e.target as HTMLElement).textContent = copied ? 'Copied' : 'Copy the address bar';
});

function fromAddress(): void {
  const asked = new URLSearchParams(location.search).get('repo');
  if (asked) void check(asked, false);
  else {
    turn++;
    button.disabled = false;
    result.hidden = true;
    say('');
  }
}
addEventListener('popstate', fromAddress);
byId('prices').textContent = PRICE_LIST.version;
fromAddress();
