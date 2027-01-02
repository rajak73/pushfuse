import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { build } from 'esbuild';
import { assertMitOnly } from './mit-only.mjs';

/** Build, and write the files only once it is clear that none of them holds code from apps/. */
async function bundle(name, options) {
  const { metafile, outputFiles } = await build({ ...options, bundle: true, format: 'esm', metafile: true, write: false });
  assertMitOnly(metafile, name);
  for (const file of outputFiles) {
    mkdirSync(dirname(file.path), { recursive: true });
    writeFileSync(file.path, file.contents);
  }
}

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
await bundle('dist', {
  entryPoints: { pushfuse: 'src/cli.ts', action: 'src/action.ts' },
  outdir: 'dist',
  platform: 'node',
  target: 'node22',
  legalComments: 'inline',
  // The YAML parser is CommonJS and asks for Node's own modules with require().
  banner: { js: "import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);" },
  define: { __VERSION__: JSON.stringify(version) },
});
chmodSync('dist/pushfuse.js', 0o755);
// The same code for docs/check, where people try it without installing anything.
await bundle('docs/check/app.js', {
  entryPoints: ['src/web.ts'],
  outfile: 'docs/check/app.js',
  minify: true,
  platform: 'browser',
  target: 'es2023',
  banner: { js: '// Built from src/web.ts. Includes yaml, see https://github.com/rajak73/pushfuse/blob/main/THIRD_PARTY.md' },
});
