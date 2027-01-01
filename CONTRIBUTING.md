# Contributing

Bug reports with a workflow that pushfuse reads wrongly are the most useful thing you can send. Paste the workflow and say what GitHub did.

```sh
npm ci
npm run check   # types, build, tests
```

You need Node 22.18 or newer, because the tests run the TypeScript files directly.

- `dist` is committed, so that `npx github:rajak73/pushfuse` and the action work without a build. The same build writes `docs/check/app.js`, which is `scan` for the browser. Run `npm run build` and commit both with your change.
- Prices live in `src/pricing.ts`. When you change one, link GitHub's pricing page in the pull request and update `PRICES_CHECKED_ON`.
- A bug in the hook must never stop someone from pushing their work. When it cannot decide, it lets the push through and says why.
- The action never reports a total it could not prove as under budget. What it does when GitHub cannot answer is `failure-policy`, in `src/decision.ts`. A change there needs a test in `test/action.test.ts` with the GitHub answer that causes it.
