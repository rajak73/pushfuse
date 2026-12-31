// Copy the numbers in docs/survey.md into docs/index.html: npm run page
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROW = /^\| ([\w.-]+\/[\w.-]+) \| (\d+) \| (\d+) \| \$([\d.]+) \| \$([\d.]+) \|$/gm;
const GROUPS = ['none', 'some', 'all']; // how many of the jobs have a time limit

/** Replace the lines between "<!-- name -->" and "<!-- /name -->". */
function put(html, name, lines) {
  const start = html.indexOf(`<!-- ${name} -->`) + `<!-- ${name} -->`.length;
  const end = html.indexOf(`<!-- /${name} -->`);
  return `${html.slice(0, start)}\n${lines.join('\n')}\n${html.slice(end)}`;
}

export function renderPage(html, survey) {
  const rows = [...survey.matchAll(ROW)].map(([, repo, jobs, open, usual, worst]) => ({
    repo,
    id: repo.replace(/[^\w-]/g, '-').toLowerCase(),
    jobs: Number(jobs),
    open: Number(open),
    group: open === jobs ? 'none' : open === '0' ? 'all' : 'some',
    usual,
    worst,
  }));
  const most = Math.max(...rows.map((r) => r.jobs));

  const cells = GROUPS.flatMap((g) => rows.filter((r) => r.group === g)).map((r, i) => {
    const note = `${r.open} of ${r.jobs} jobs have no time limit`;
    return `<a class="cell ${r.group}" href="#${r.id}" tabindex="${i === 0 ? 0 : -1}" data-repo="${r.repo}" data-note="${note}" aria-label="${r.repo}: ${note}"></a>`;
  });

  const bar = (kind, n) => (n === 0 ? '' : `<i class="${kind}" style="width:${((n / most) * 100).toFixed(2)}%"></i>`);
  const table = rows.map((r) => [
    `<tr id="${r.id}">`,
    `<th scope="row"><a href="https://github.com/${r.repo}/tree/HEAD/.github/workflows">${r.repo.replace('/', '/<wbr>')}</a></th>`,
    `<td class="bar" aria-hidden="true"><span>${bar('open', r.open)}${bar('set', r.jobs - r.open)}</span></td>`,
    `<td>${r.jobs}</td><td>${r.open}</td><td class="usual">$${r.usual}</td><td>$${r.worst}</td>`,
    '</tr>',
  ].join(''));

  const legend = { none: 'no job has a limit', some: 'some jobs have no limit', all: 'every job has a limit' };
  const captions = GROUPS.map((g) => `<span><span class="key ${g}"></span><b>${rows.filter((r) => r.group === g).length}</b> ${legend[g]}</span>`);

  return put(put(put(html, 'cells', cells), 'legend', captions), 'rows', table);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const docs = resolve(import.meta.dirname, '../docs');
  const file = resolve(docs, 'index.html');
  writeFileSync(file, renderPage(readFileSync(file, 'utf8'), readFileSync(resolve(docs, 'survey.md'), 'utf8')));
}
