import { type Pair, type YAMLMap, isMap, isScalar, parseDocument } from 'yaml';
import type { Durations } from './estimate.ts';
import { type Repo, type Workflow, parseWorkflow } from './workflow.ts';
import { normaliseOn } from './triggers.ts';

export interface Edit {
  /** Line number in the original file that the new lines go before, counted from 1. */
  line: number;
  added: string[];
  why: string;
}

export interface FileFix {
  path: string;
  text: string;
  edits: Edit[];
  /** Things left for a person to decide. */
  notes: string[];
}

/**
 * On the default branch every run gets a group of its own, so nothing there is cancelled or skipped.
 * Without that, GitHub would drop a waiting run on main when a newer one arrives, even with cancelling off.
 */
const GROUP =
  "${{ github.workflow }}-${{ github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && github.run_id || github.ref }}";
const PUSH_TYPES = ['opened', 'synchronize', 'reopened', 'ready_for_review', 'converted_to_draft'];

type MapPair = Pair & { key: { range?: [number, number, number] } };
const pairs = (map: YAMLMap): MapPair[] => map.items as MapPair[];
const keyOf = (p: Pair): string => (isScalar(p.key) ? String(p.key.value) : '');
const find = (map: YAMLMap, key: string): MapPair | undefined => pairs(map).find((p) => keyOf(p) === key);

/** Twice the longest run we have seen, within reason. Without history, the fallback. */
function timeoutFor(wf: string, id: string, name: string, durations: Durations, fallback: number): number {
  const seen = durations[`${wf}::${name}`] ?? durations[`${wf}::${id}`];
  return seen ? Math.min(360, Math.max(10, Math.ceil((seen.longest * 2) / 5) * 5)) : fallback;
}

/**
 * Add the missing safety settings to one workflow.
 * Lines are only ever inserted, so comments, quoting and layout stay as they were.
 */
export function fixWorkflow(wf: Workflow, durations: Durations = {}, fallbackTimeout = 30): FileFix {
  const { text, path } = wf;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const doc = parseDocument(text, { logLevel: 'silent' });
  const root = doc.contents;
  const edits: Edit[] = [];
  const notes: string[] = [];
  const none = { path, text, edits: [], notes };
  if (!isMap(root) || root.flow) return none;

  const lineAt = (offset: number): number => text.slice(0, offset).split('\n').length;
  const columnAt = (offset: number): number => offset - (text.lastIndexOf('\n', offset - 1) + 1);
  const lines = text.split('\n');

  const jobsPair = find(root, 'jobs');
  if (!jobsPair || !isMap(jobsPair.value) || !jobsPair.key.range) return none;

  const events = normaliseOn(wf.on);
  const pushBranches = events.push?.branches;
  const mainOnly = Array.isArray(pushBranches) && pushBranches.every((b) => b === 'main' || b === 'master');
  const tagsOnly = events.push?.tags !== undefined && pushBranches === undefined;
  const runsOnBranches = events.pull_request !== undefined || (events.push !== undefined && !mainOnly && !tagsOnly);
  const types = events.pull_request?.types;
  const otherTypes = Array.isArray(types) && types.some((t) => !PUSH_TYPES.includes(String(t)));
  const jobs = Object.values(wf.jobs);
  if (wf.concurrency === undefined && runsOnBranches && !jobs.some((j) => j.concurrency !== undefined)) {
    if (events.workflow_call !== undefined) {
      // The caller and the called workflow would share a group, and the second would cancel the first.
      notes.push('other workflows call this one, so add a concurrency group to the callers instead');
    } else if (otherTypes) {
      notes.push('it also runs when a label or title changes, and that run would cancel the tests of the last push');
    } else if (jobs.some((j) => j.environment !== undefined)) {
      notes.push('it deploys to an environment, so decide yourself whether a new push may cancel a running deploy');
    } else {
      let at = lineAt(jobsPair.key.range[0]);
      while (at > 1 && /^#/.test(lines[at - 2]!)) at--;
      edits.push({
        line: at,
        added: ['concurrency:', `  group: ${GROUP}`, '  cancel-in-progress: true', ''],
        why: 'a new push stops the runs it replaces, except on the default branch',
      });
    }
  }

  for (const pair of pairs(jobsPair.value)) {
    const job = pair.value;
    const id = keyOf(pair);
    if (!isMap(job) || find(job, 'uses') || find(job, 'timeout-minutes')) continue;
    const runsOn = find(job, 'runs-on');
    const end = (runsOn?.value as { range?: [number, number, number] } | null)?.range?.[1];
    if (!runsOn?.key.range || end === undefined || job.flow) {
      notes.push(`job "${id}" is written on one line, so add timeout-minutes by hand`);
      continue;
    }
    const name = typeof wf.jobs[id]?.name === 'string' ? (wf.jobs[id].name as string) : id;
    const minutes = timeoutFor(path, id, name, durations, fallbackTimeout);
    edits.push({
      line: lineAt(Math.max(end - 1, runsOn.key.range[0])) + 1,
      added: [`${' '.repeat(columnAt(runsOn.key.range[0]))}timeout-minutes: ${minutes}`],
      why: `job "${id}" could run for 6 hours`,
    });
  }
  if (edits.length === 0) return none;

  const out = [...lines];
  if (out.at(-1) !== '' && edits.some((e) => e.line > lines.length)) out[out.length - 1] += eol === '\r\n' ? '\r' : '';
  for (const e of [...edits].sort((a, b) => b.line - a.line)) {
    out.splice(e.line - 1, 0, ...e.added.map((l) => (eol === '\r\n' ? `${l}\r` : l)));
  }
  const fixed = out.join('\n');
  assertOnlyAdded(wf, parseWorkflow(path, fixed));
  return { path, text: fixed, edits, notes };
}

/** Read the result back and make sure nothing but the two settings changed. */
function assertOnlyAdded(before: Workflow, after: Workflow): void {
  const strip = (w: Workflow): string =>
    JSON.stringify([
      w.name,
      w.on,
      Object.entries(w.jobs).map(([id, j]) => [id, before.jobs[id]?.['timeout-minutes'] === undefined ? { ...j, 'timeout-minutes': undefined } : j]),
    ]);
  if (strip(before) !== strip(after)) throw new Error(`could not edit ${before.path} safely, so it was left alone`);
}

export const fixRepo = (repo: Repo, durations: Durations, timeout: number): FileFix[] =>
  repo.workflows.map((wf) => fixWorkflow(wf, durations, timeout));
