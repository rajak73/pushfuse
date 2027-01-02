# Licensing

This repository holds two kinds of code under two licences.

| Path | What it is | Licence |
|---|---|---|
| Everything outside `apps/` | The CLI, the GitHub Action, the page in `docs/check`, and the shared code in `packages/` | MIT, in [LICENSE](LICENSE) |
| `apps/` | The PushFuse server | Proprietary, in [apps/api/LICENSE](apps/api/LICENSE) |

The MIT code stays MIT, and contributions made to it keep their licence. Nothing in `apps/` changes that.

## How the line is kept

- **Code flows one way.** The server may use the MIT packages. The CLI, the action and the page never use code from `apps/`.
- **The build checks it.** `scripts/build.mjs` stops with an error if anything under `apps/` would end up in `dist/pushfuse.js`, `dist/action.js` or `docs/check/app.js`.
- **The npm package holds no server code.** It is built from the `files` list in `package.json`, which names `dist/` and a few documents, not `apps/`.
- **Downloads of the action hold no server code.** `.gitattributes` leaves `apps/` out of the archives GitHub makes of a tag or a branch. Those archives are what `uses: rajak73/pushfuse@v1` downloads and what `npx github:rajak73/pushfuse` installs.
- **The server is never published.** Its `package.json` is `private`, with the licence `UNLICENSED`.

The repository is public, so anyone can read the code in `apps/`. Reading it grants no right to use, copy or run it.

## Contributions

Pull requests outside `apps/` are welcome, under MIT, as before. Changes to `apps/` come from the maintainer, because code written by others could not become part of proprietary software without a separate agreement.
