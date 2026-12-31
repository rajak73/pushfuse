import { chmodSync, readFileSync } from 'node:fs';
import { build } from 'esbuild';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
await build({
  entryPoints: { pushfuse: 'src/cli.ts', action: 'src/action.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  legalComments: 'inline',
  // The YAML parser is CommonJS and asks for Node's own modules with require().
  banner: { js: "import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);" },
  define: { __VERSION__: JSON.stringify(version) },
});
chmodSync('dist/pushfuse.js', 0o755);
// The same code for docs/check, where people try it without installing anything.
await build({
  entryPoints: ['src/web.ts'],
  outfile: 'docs/check/app.js',
  bundle: true,
  minify: true,
  platform: 'browser',
  target: 'es2023',
  format: 'esm',
  banner: { js: '// Built from src/web.ts. Includes yaml, see https://github.com/rajak73/pushfuse/blob/main/THIRD_PARTY.md' },
});
