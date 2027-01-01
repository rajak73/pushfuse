import { type Pair, type YAMLMap, isMap, isScalar, parseDocument } from 'yaml';
import { type Workflow, parseWorkflow } from './workflow.ts';

export interface Edit {
  /** Line number in the original file that the new lines go before, counted from 1. */
  line: number;
  /** Lines of the original file, from `line` on, that the new lines replace. */
  removed?: string[];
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

/** A proposed edit failed validation; the original file is still safe to use. */
class UnsafeEditError extends Error {}

/** Keep processing other workflows when a proposed edit cannot be proved safe. */
export function editSafely(wf: Workflow, run: () => FileFix): FileFix {
  try {
    return run();
  } catch (e) {
    if (!(e instanceof UnsafeEditError)) throw e;
    return { path: wf.path, text: wf.text, edits: [], notes: ['could not edit it safely, so add the lines by hand'] };
  }
}

type Node = { range?: [number, number, number] };
export type MapPair = Pair & { key: Node };

export const keyOf = (p: Pair): string => (isScalar(p.key) ? String(p.key.value) : '');
export const find = (map: YAMLMap, key: string): MapPair | undefined =>
  (map.items as MapPair[]).find((p) => keyOf(p) === key);

export interface JobNode {
  id: string;
  /** Undefined when the job is not a plain block, so lines can't be inserted into it. */
  map: YAMLMap | undefined;
}

/** Where things are in a workflow file, so new lines can go in without touching the old ones. */
export class Layout {
  readonly lines: string[];
  readonly jobs: JobNode[] = [];
  /** Line of the `jobs:` key, or 0 when the file is not laid out in blocks. */
  readonly jobsLine: number = 0;
  readonly jobIndent: number = 2;
  private readonly text: string;

  constructor(text: string) {
    this.text = text;
    this.lines = text.split('\n');
    const root = parseDocument(text, { logLevel: 'silent' }).contents;
    if (!isMap(root) || root.flow) return;
    const jobs = find(root, 'jobs');
    if (!jobs?.key.range || !isMap(jobs.value) || jobs.value.flow) return;
    this.jobsLine = this.lineOf(jobs.key.range[0]);
    const first = (jobs.value.items as MapPair[])[0]?.key.range?.[0];
    if (first !== undefined) this.jobIndent = this.columnOf(first);
    for (const pair of jobs.value.items) {
      this.jobs.push({ id: keyOf(pair), map: isMap(pair.value) && !pair.value.flow ? pair.value : undefined });
    }
  }

  lineOf(offset: number): number {
    return this.text.slice(0, offset).split('\n').length;
  }
  columnOf(offset: number): number {
    return offset - (this.text.lastIndexOf('\n', offset - 1) + 1);
  }
  /** Line and indent of a key inside a job. */
  keyAt(map: YAMLMap, key: string): { line: number; indent: string; endLine: number } | undefined {
    const pair = find(map, key);
    const start = pair?.key.range?.[0];
    const end = (pair?.value as Node | null)?.range?.[1];
    if (start === undefined || end === undefined) return undefined;
    return { line: this.lineOf(start), indent: ' '.repeat(this.columnOf(start)), endLine: this.lineOf(Math.max(end - 1, start)) };
  }
}

type Job = Record<string, unknown>;

/**
 * Insert the lines, read the result back, and make sure that everything else still means the same.
 * `undo` takes the additions out of a job again. It returns undefined for a job that is new.
 */
export function applyEdits(wf: Workflow, edits: Edit[], undo: (id: string, job: Job) => Job | undefined): string {
  const crlf = wf.text.includes('\r\n');
  const out = wf.text.split('\n');
  if (crlf && out.at(-1) !== '' && edits.some((e) => e.line > out.length)) out[out.length - 1] += '\r';
  for (const e of [...edits].sort((a, b) => b.line - a.line)) {
    out.splice(e.line - 1, e.removed?.length ?? 0, ...e.added.map((l) => (crlf ? `${l}\r` : l)));
  }
  const text = out.join('\n');
  const unsafe = () => new UnsafeEditError(`could not edit ${wf.path} safely, so it was left alone`);
  let after: Workflow;
  try {
    after = parseWorkflow(wf.path, text);
  } catch {
    throw unsafe();
  }
  const undone = Object.entries(after.jobs).flatMap(([id, job]) => {
    const old = undo(id, job);
    return old ? [[id, old]] : [];
  });
  if (JSON.stringify([wf.name, wf.on, Object.entries(wf.jobs)]) !== JSON.stringify([after.name, after.on, undone])) {
    throw unsafe();
  }
  return text;
}

export const without = (job: Job, key: string): Job => Object.fromEntries(Object.entries(job).filter(([k]) => k !== key));
