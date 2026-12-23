// Record the picture in the README from real output: npm run build && node scripts/demo.mjs
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const here = resolve(import.meta.dirname, '..');
const cli = join(here, 'dist/pushfuse.js');
const root = mkdtempSync(join(tmpdir(), 'pushfuse-demo-'));
const work = join(root, 'app');
cpSync(join(here, 'examples/typical'), work, { recursive: true });

const env = {
  PATH: process.env.PATH,
  HOME: root,
  FORCE_COLOR: '1',
  CLAUDECODE: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_AUTHOR_NAME: 'agent',
  GIT_AUTHOR_EMAIL: 'agent@example.com',
  GIT_COMMITTER_NAME: 'agent',
  GIT_COMMITTER_EMAIL: 'agent@example.com',
};
const run = (cmd, ...args) => {
  const r = spawnSync(cmd, args, { cwd: work, env, encoding: 'utf8' });
  return `${r.stdout}${r.stderr}`;
};

run('git', 'init', '-q', '--bare', '-b', 'main', join(root, 'remote.git'));
run('git', 'init', '-q', '-b', 'main');
run('git', 'remote', 'add', 'origin', join(root, 'remote.git'));
run('git', 'add', '-A');
run('git', 'commit', '-q', '-m', 'first');
run('git', 'push', '-q', 'origin', 'main');
run('git', 'switch', '-q', '-c', 'fix-login');

const scan = run('node', cli, 'scan').trim().split('\n');
const end = scan.findIndex((l) => l.includes('Next:'));
run('node', cli, 'arm');
let push = '';
for (let i = 0; i < 40 && !push.includes('stopped'); i++) {
  run('git', 'commit', '-q', '--allow-empty', '-m', `try ${i}`);
  push = run('git', 'push', 'origin', 'fix-login');
}
const lines = [
  '\x1b[2m$\x1b[22m npx github:rajak73/pushfuse scan',
  '',
  ...scan.slice(0, end).join('\n').trim().split('\n'),
  '',
  '\x1b[2m# an agent, a few pushes later\x1b[22m',
  '\x1b[2m$\x1b[22m git push origin fix-login',
  ...push.trim().split('\n').filter((l) => !l.startsWith('error:')).map((l, i) => (i === 0 ? `\x1b[1m\x1b[31m${l}\x1b[39m\x1b[22m` : l)),
];

const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const colours = { 31: '#ff7b72', 32: '#7ee787', 33: '#e3b341' };
function render(line) {
  let bold = false;
  let dim = false;
  let fill;
  return line
    .split(/(\x1b\[\d+m)/)
    .map((part) => {
      const code = /^\x1b\[(\d+)m$/.exec(part)?.[1];
      if (!code) {
        if (!part) return '';
        const style = `${bold ? ' font-weight="700"' : ''}${fill ? ` fill="${fill}"` : dim ? ' fill="#8b949e"' : ''}`;
        return style ? `<tspan${style}>${escape(part)}</tspan>` : escape(part);
      }
      if (code === '1') bold = true;
      else if (code === '2') dim = true;
      else if (code === '22') bold = dim = false;
      else fill = colours[code];
      return '';
    })
    .join('');
}

const row = 20;
const longest = Math.max(...lines.map((l) => l.replace(/\x1b\[\d+m/g, '').length));
const width = Math.ceil(longest * 8.05) + 48;
const height = lines.length * row + 64;
const text = lines
  .map((l, i) => `<text x="24" y="${58 + i * row}" xml:space="preserve">${render(l)}</text>`)
  .join('\n');
writeFileSync(
  join(here, 'docs/demo.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="pushfuse scan shows what one push can cost, then the hook stops an agent's push">
<rect width="100%" height="100%" rx="10" fill="#0d1117"/>
<circle cx="24" cy="22" r="6" fill="#ff5f56"/><circle cx="44" cy="22" r="6" fill="#ffbd2e"/><circle cx="64" cy="22" r="6" fill="#27c93f"/>
<g font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, 'DejaVu Sans Mono', monospace" font-size="13.4" fill="#e6edf3">
${text}
</g>
</svg>
`,
);
console.log(`docs/demo.svg, ${lines.length} lines`);
