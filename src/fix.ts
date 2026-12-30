import { type Edit, type FileFix, Layout, applyEdits, editSafely, without } from './edit.ts';
import { type Durations, history } from './estimate.ts';
import { normaliseOn, startsOnBranches } from './triggers.ts';
import type { Repo, Workflow } from './workflow.ts';

/**
 * On the default branch every run gets a group of its own, so nothing there is cancelled or skipped.
 * Without that, GitHub would drop a waiting run on main when a newer one arrives, even with cancelling off.
 */
const GROUP =
  "${{ github.workflow }}-${{ github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && github.run_id || github.ref }}";
const PUSH_TYPES = ['opened', 'synchronize', 'reopened', 'ready_for_review', 'converted_to_draft'];

/** Twice the longest run we have seen, within reason. Without history, the fallback. */
function timeoutFor(wf: Workflow, id: string, durations: Durations, fallback: number): number {
  const name = wf.jobs[id]?.name;
  const called = normaliseOn(wf.on).workflow_call !== undefined;
  const seen = history(durations, called ? undefined : wf.path, [typeof name === 'string' ? name : id]);
  return seen ? Math.min(360, Math.max(10, Math.ceil((seen.longest * 2) / 5) * 5)) : fallback;
}

/**
 * Add the missing safety settings to one workflow.
 * Lines are only ever inserted, so comments, quoting and layout stay as they were.
 */
export function fixWorkflow(wf: Workflow, durations: Durations = {}, fallbackTimeout = 30): FileFix {
  const { text, path } = wf;
  const layout = new Layout(text);
  const edits: Edit[] = [];
  const notes: string[] = [];
  const none = { path, text, edits: [], notes };
  if (!layout.jobsLine) return none;

  const events = normaliseOn(wf.on);
  const types = events.pull_request?.types;
  const otherTypes = Array.isArray(types) && types.some((t) => !PUSH_TYPES.includes(String(t)));
  const jobs = Object.values(wf.jobs);
  if (wf.concurrency === undefined && startsOnBranches(wf.on) && !jobs.some((j) => j.concurrency !== undefined)) {
    if (events.workflow_call !== undefined) {
      // The caller and the called workflow would share a group, and the second would cancel the first.
      notes.push('other workflows call this one, so add a concurrency group to the callers instead');
    } else if (otherTypes) {
      notes.push('it also runs when a label or title changes, and that run would cancel the tests of the last push');
    } else if (jobs.some((j) => j.environment !== undefined)) {
      notes.push('it deploys to an environment, so decide yourself whether a new push may cancel a running deploy');
    } else {
      let at = layout.jobsLine;
      while (at > 1 && layout.lines[at - 2]!.startsWith('#')) at--;
      edits.push({
        line: at,
        added: ['concurrency:', `  group: ${GROUP}`, '  cancel-in-progress: true', ''],
        why: 'a new push stops the runs it replaces, except on the default branch',
      });
    }
  }

  for (const { id, map } of layout.jobs) {
    const job = wf.jobs[id];
    if (!job || job.uses !== undefined || job['timeout-minutes'] !== undefined) continue;
    const runsOn = map && layout.keyAt(map, 'runs-on');
    if (!runsOn) {
      notes.push(`job "${id}" is written on one line, so add timeout-minutes by hand`);
      continue;
    }
    const minutes = timeoutFor(wf, id, durations, fallbackTimeout);
    edits.push({
      line: runsOn.endLine + 1,
      added: [`${runsOn.indent}timeout-minutes: ${minutes}`],
      why: `job "${id}" could run for 6 hours`,
    });
  }
  if (edits.length === 0) return none;

  const fixed = applyEdits(wf, edits, (id, job) =>
    wf.jobs[id]?.['timeout-minutes'] === undefined ? without(job, 'timeout-minutes') : job,
  );
  return { path, text: fixed, edits, notes };
}

export const fixRepo = (repo: Repo, durations: Durations, timeout: number): FileFix[] =>
  repo.workflows.map((wf) => editSafely(wf, () => fixWorkflow(wf, durations, timeout)));
