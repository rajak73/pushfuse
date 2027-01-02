# Contributing

Bug reports with a workflow that pushfuse reads wrongly are the most useful thing you can send. Paste the workflow and say what GitHub did.

```sh
npm ci
npm run check   # types, build, tests
```

You need Node 22.18 or newer, because the tests run the TypeScript files directly.

`npm ci` also installs the PushFuse server in `apps/api` and its database tools. For the CLI and the action alone, `npm ci --workspace=packages/core --include-workspace-root` is enough, and it is what CI uses for them.

- `dist` is committed, so that `npx github:rajak73/pushfuse` and the action work without a build. The same build writes `docs/check/app.js`, which is `scan` for the browser. Run `npm run build` and commit both with your change.
- Prices live in `packages/core/src/pricing.ts`, which the CLI, the action and the server share. A published price list never changes, because stored costs name the version they were worked out with. To change a price, give `PRICE_LIST` a new `version`, the day you copied the prices, add the new list to `PUBLISHED` in `test/cost.test.ts`, and link GitHub's pricing page in the pull request.
- `apps/` is the PushFuse server. It is not open source, and [LICENSING.md](LICENSING.md) explains the line. The CLI, the action and `packages/` never import from `apps/`, and the build stops if they do. `apps/api/README.md` says how to run the server and its tests.
- A bug in the hook must never stop someone from pushing their work. When it cannot decide, it lets the push through and says why.
- Dependabot proposes updates each Monday, for the npm packages and for the actions the workflows use, a week after each release. An update of esbuild, which writes the bundles, or of `yaml`, which they hold, changes `dist`: check out its branch, run `npm run build` and commit the result before merging it. It proposes no new major version of Prisma: Prisma 8 is a different ORM, and moving the server to it is a change of its own. CodeQL scans every pull request and `main`, and its alerts are under the repository's Security tab.
- The action never reports a total it could not prove as under budget. What it does when GitHub cannot answer is `failure-policy`, in `src/decision.ts`. A change there needs a test in `test/action.test.ts` with the GitHub answer that causes it.
