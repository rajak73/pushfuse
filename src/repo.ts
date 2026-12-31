import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Repo, parseRepo } from './workflow.ts';

/** Read the workflows of a repository on this machine. */
export function loadRepo(root: string): Repo {
  let names: string[];
  try {
    names = readdirSync(join(root, '.github', 'workflows')).filter((n) => /\.ya?ml$/.test(n)).sort();
  } catch {
    names = [];
  }
  return parseRepo(names.map((name) => ({ path: `.github/workflows/${name}`, text: readFileSync(join(root, '.github', 'workflows', name), 'utf8') })));
}
