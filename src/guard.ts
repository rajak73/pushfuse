import { type Edit, type FileFix, Layout, applyEdits, editSafely, without } from './edit.ts';
import { normaliseOn, startsOnBranches } from './triggers.ts';
import type { Repo, Workflow } from './workflow.ts';

const ACTION = 'rajak73/pushfuse';
const JOB = 'fuse';

const usesPushfuse = (wf: Workflow): boolean =>
  Object.values(wf.jobs).some(
    (j) => Array.isArray(j.steps) && j.steps.some((s) => String((s as { uses?: unknown } | null)?.uses ?? '').startsWith(`${ACTION}@`)),
  );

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
    if (/(always|cancelled|failure)\s*\(/.test(String(job.if ?? ''))) {
      notes.push(`job "${id}" runs even when an earlier job fails, so a blown fuse does not stop it`);
    }
    if (job.needs !== undefined) continue;
    const anchor = map && (layout.keyAt(map, 'runs-on') ?? layout.keyAt(map, 'uses'));
    if (!anchor) {
      notes.push(`job "${id}" is written on one line, so add "needs: ${JOB}" by hand`);
      continue;
    }
    waiting.add(id);
    edits.push({ line: anchor.line, added: [`${anchor.indent}needs: ${JOB}`], why: `job "${id}" waits for the fuse` });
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
    `    - uses: ${ACTION}@main`,
  ];
  edits.unshift({
    line: layout.jobsLine + 1,
    added: [...inner.map((l) => outer + l), ''],
    why: 'checks the limits first, for $0.002 a run',
  });
  const guarded = applyEdits(wf, edits, (id, job) => (id === JOB ? undefined : waiting.has(id) ? without(job, 'needs') : job));
  return { path, text: guarded, edits, notes };
}

export const guardRepo = (repo: Repo): FileFix[] => repo.workflows.map((wf) => editSafely(wf, () => guardWorkflow(wf)));
