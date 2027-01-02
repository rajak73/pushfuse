/**
 * The CLI, the action and the page in docs/check are MIT. Code under apps/ is not, so it must never end up in
 * them. Throws when an esbuild metafile shows that it would. See LICENSING.md.
 */
export function assertMitOnly(metafile, bundle) {
  const leaked = Object.keys(metafile.inputs).filter((path) => path.replaceAll('\\', '/').startsWith('apps/'));
  if (leaked.length) throw new Error(`${bundle} is MIT, but it would include ${leaked.join(', ')}, which is not. See LICENSING.md.`);
}
