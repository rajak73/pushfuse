import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { type BuildOptions, type Metafile, build } from 'esbuild';
import { assertMitOnly } from '../scripts/mit-only.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const metafile = async (options: BuildOptions): Promise<Metafile> =>
  (await build({ ...options, absWorkingDir: ROOT, bundle: true, format: 'esm', metafile: true, write: false, logLevel: 'silent' })).metafile;

test('the CLI, the action and the page are built from MIT code only', async () => {
  const bundles = [
    await metafile({ entryPoints: ['src/cli.ts', 'src/action.ts'], outdir: 'out', platform: 'node' }),
    await metafile({ entryPoints: ['src/web.ts'], outfile: 'out.js', platform: 'browser' }),
  ];
  for (const bundle of bundles) {
    assert.doesNotThrow(() => assertMitOnly(bundle, 'dist'));
    assert.deepEqual(Object.keys(bundle.inputs).filter((file) => !/^(src|packages\/core\/src|node_modules\/yaml)\//.test(file)), []);
  }
});

test('the build stops when code from apps/ would end up in an MIT bundle', async () => {
  const leaked = await metafile({
    stdin: { contents: "import { loadConfig } from './apps/api/src/config.ts'; console.log(loadConfig);", resolveDir: ROOT, loader: 'ts' },
    platform: 'node',
  });
  assert.throws(() => assertMitOnly(leaked, 'dist'), /^Error: dist is MIT, but it would include apps\/api\/src\/config\.ts, which is not\. See LICENSING\.md\.$/);
});
