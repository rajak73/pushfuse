import type { YAMLMap } from 'yaml';
import { type Edit, type FileFix, Layout, applyEdits, editSafely, without } from './edit.ts';
import { normaliseOn, startsOnBranches } from './triggers.ts';
import { type Repo, type Workflow, needsOf, runsAfterFailure } from './workflow.ts';

const ACTION = 'rajak73/pushfuse';
const JOB = 'fuse';

const usesPushfuse = (wf: Workflow): boolean =>
  Object.values(wf.jobs).some(
    (j) => Array.isArray(j.steps) && j.steps.some((s) => String((s as { uses?: unknown } | null)?.uses ?? '').startsWith(`${ACTION}@`)),
  );

type Job = Record<string, unknown>;
const EMPTY_NEEDS = /^(\s*needs\s*:\s*)\[\s*\]/;

/** The line that makes a job with no needs wait for the fuse, or why we can not write it. */
function waitForFuse(layout: Layout, map: YAMLMap | undefined, job: Job): Omit<Edit, 'why'> | string {
  if (!map) return 'is written on one line';
  if (job.needs === undefined) {
    const at = layout.keyAt(map, 'runs-on') ?? layout.keyAt(map, 'uses');
    return at ? { line: at.line, added: [`${at.indent}needs: ${JOB}`] } : 'is written on one line';
  }
  // `needs: []` starts the job at once, like no needs at all.
  const at = layout.keyAt(map, 'needs');
  const old = at && at.line === at.endLine ? (layout.lines[at.line - 1] ?? '').replace(/\r$/, '') : '';
  if (!at || !EMPTY_NEEDS.test(old)) return 'has an empty needs: that we can not rewrite';
  return { line: at.line, removed: [old], added: [old.replace(EMPTY_NEEDS, `$1${JOB}`)] };
}

/** Put a fuse in front of every job of a workflow that branches can start. */
export function guardWorkflow(wf: Workflow): FileFix {
  const { path, text } = wf;
  const notes: string[] = [];
  const none = { path, text, edits: [], notes };
  if (!startsOnBranches(wf.on) || usesPushfuse(wf)) return none;
  if (normaliseOn(wf.on).workflow_call !== undefined) {
    notes.push('other workflows call this one, so put the fuse in the callers');
    return none;
  }
  const layout = new Layout(text);
  if (!layout.jobsLine || JOB in wf.jobs) {
    notes.push(layout.jobsLine ? `it already has a job named "${JOB}", so add pushfuse by hand` : 'it is written on one line, so add pushfuse by hand');
    return none;
  }

  const edits: Edit[] = [];
  const waiting = new Set<string>();
  for (const { id, map } of layout.jobs) {
    const job = wf.jobs[id];
    if (!job) continue;
    if (runsAfterFailure(job)) {
      notes.push(`job "${id}" runs even when an earlier job fails, so a blown fuse does not stop it`);
    }
    // GitHub skips a job when any job above it failed, not only the jobs it names, so the fuse
    // already stops a job that needs another one. Only a status function in its own if: lets it run.
    if (needsOf(job).length > 0) continue;
    const edit = waitForFuse(layout, map, job);
    if (typeof edit === 'string') {
      notes.push(`job "${id}" ${edit}, so add "needs: ${JOB}" by hand`);
      continue;
    }
    waiting.add(id);
    edits.push({ ...edit, why: `job "${id}" waits for the fuse` });
  }
  if (edits.length === 0) return none;

  const outer = ' '.repeat(layout.jobIndent);
  const inner = [
    `${JOB}:`,
    '  runs-on: ubuntu-slim',
    '  timeout-minutes: 3',
    '  permissions:',
    '    actions: read',
    '    contents: read',
    '    pull-requests: read',
    '  steps:',
    `    - uses: ${ACTION}@v1`,
  ];
  edits.unshift({
    line: layout.jobsLine + 1,
    added: [...inner.map((l) => outer + l), ''],
    why: 'checks the limits first, for $0.002 a run',
  });
  // Taking the fuse out of the jobs again must give back the workflow we started from.
  const undo = (id: string, job: Job): Job | undefined => {
    if (id === JOB) return undefined;
    if (!waiting.has(id) || job.needs !== JOB) return job;
    const before = wf.jobs[id]?.needs;
    return before === undefined ? without(job, 'needs') : { ...job, needs: before };
  };
  const guarded = applyEdits(wf, edits, undo);
  return { path, text: guarded, edits, notes };
}

export const guardRepo = (repo: Repo): FileFix[] => repo.workflows.map((wf) => editSafely(wf, () => guardWorkflow(wf)));
