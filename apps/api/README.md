# PushFuse server

The server behind budgets that span a whole GitHub account. The pushfuse action asks it before a run's expensive jobs start, and a GitHub App keeps it told about the account's repositories and runs.

It is optional. The CLI and the action work without it, as they always have, and send nothing to it unless a workflow sets `server-url`.

This directory is proprietary, unlike the rest of the repository. See [LICENSE](LICENSE) and [LICENSING.md](../../LICENSING.md).

## Run it

You need Node 22.18 or newer and PostgreSQL 13 or newer.

```sh
npm ci                                   # at the root of the repository
cd apps/api
export DATABASE_URL=postgresql://pushfuse:pushfuse@localhost:5432/pushfuse
export PUSHFUSE_PUBLIC_URL=https://pushfuse.example.com   # where the action reaches this server
export PUSHFUSE_WEBHOOK_SECRET=...       # the GitHub App's webhook secret
npm run generate                         # the Prisma client, into src/generated
npm run migrate                          # prisma migrate deploy
npm start
```

| Variable | Needed | What it is |
|---|---|---|
| `DATABASE_URL` | yes | The Postgres database |
| `PUSHFUSE_PUBLIC_URL` | yes | The `https://` address the action calls. Its origin is the audience every OIDC token has to be made for. Plain `http://` works only for `localhost` |
| `PUSHFUSE_WEBHOOK_SECRET` | yes | The GitHub App's webhook secret, at least 16 characters |
| `PUSHFUSE_WORKER` | no | `on` unless set: this process also works through the webhook queue. Any number of processes may, and `off` leaves it to others |
| `HOST` | no | Where to listen, `0.0.0.0` unless set |
| `PORT` | no | `3000` unless set |
| `LOG_LEVEL` | no | `info` unless set. Logs never hold an `Authorization`, `Cookie` or signature header |

`GET /v1/health` answers `{"status":"ok"}` while the process runs. It does not ask the database.

To upgrade, stop every process of the old version before `npm run migrate`, and start the new one after it. The migrations change tables the old code writes to, so an old process left running may fail its requests and its webhooks until it stops. The webhooks it failed are tried again.

Errors are `application/problem+json`, as [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) describes. A 500 says only that the server failed, and the error goes to the log.

## Connect a GitHub App

The server learns about an account's repositories, runs and jobs from a GitHub App that the account installs. Whoever runs the server creates the App and owns it; nothing here creates one.

1. Make a webhook secret, for example with `openssl rand -hex 32`, and give it to the server as `PUSHFUSE_WEBHOOK_SECRET`.
2. On GitHub, open **Settings → Developer settings → GitHub Apps → New GitHub App**, under the account that will own it.
3. Set the webhook URL to `https://<your server>/v1/webhooks/github` and the webhook secret to the one from step 1.
4. Give it **Actions: Read** and **Metadata: Read**, nothing more, and subscribe it to **Workflow run** and **Workflow job**. GitHub sends the installation events to every App without a subscription.

[`github-app.json`](github-app.json) has the same settings as a [GitHub App manifest](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest), with a placeholder where the server's URL goes.

### What the server does with a webhook

`POST /v1/webhooks/github` checks `X-Hub-Signature-256` against the raw body first and answers 401 when it does not match, before anything reads the body. A signed delivery is stored once by its `X-GitHub-Delivery` id and answered with 202 straight away; a replayed delivery is stored once, whatever its body, and answered with `"duplicate": true`.

The worker then applies each delivery in one transaction with everything it changes:

| Event | What changes |
|---|---|
| `installation` | The account and the installation, and the repositories a new installation lists. `deleted` marks them removed; their data stays until it is deleted on purpose |
| `installation_repositories` | Repositories added to or taken out of the installation |
| `workflow_run` | The run attempt. A delivery older than the stored one changes nothing, as GitHub does not promise the order |
| `workflow_job` | The job, and once it completes, what it cost in the cost ledger, measured the way GitHub bills it and at the price list in `@pushfuse/core`, once per job |

Other events are marked done and change nothing. An installation webhook that reached the server before the one whose state it holds, as one that failed and is tried again after the next went through, changes nothing. A delivery that fails is tried again after 30 seconds, then twice as long each time up to an hour; after 8 attempts, or at once when the payload lacks a field the server needs, it is left as `failed` with the reason in `webhook_delivery.error`. To try one again:

```sql
UPDATE webhook_delivery SET status = 'pending', attempts = 0, next_attempt_at = now() WHERE delivery_id = '<X-GitHub-Delivery>';
```

GitHub does not resend a delivery the server could not take, for example while the database was down. Redeliver those from the App's **Advanced** settings; the ones already stored stay stored once.

The cost ledger, `cost_entry`, is append-only: the database refuses to change a row. Deleting an account's rows still works.

## Budgets and decisions

A budget limits what runs may cost, how many pushes may start them, or both, in each calendar hour, day or month in UTC. An **org** budget counts every repository of the account, a **repository** budget one repository, and a **branch** budget each branch of one repository on its own, except its default branch. An **agent** budget counts the runs of one agent, or of each agent on its own, in one repository or in every one; [which agent a run is for](#which-agent-a-run-is-for) says which agents a run counts for. A budget either **blocks** the runs that would pass it or only **warns**.

Until the dashboard arrives, budgets are set up from this directory, with `DATABASE_URL` set:

```sh
npm run budgets -- add acme --scope repository --repository acme/app --period day --usd 5 --pushes 20
npm run budgets -- add acme --scope org --period month --usd 200 --on-exceed warn
npm run budgets -- add acme --scope agent --agent claude --period day --usd 20
npm run budgets -- add acme --scope agent --repository acme/app --period hour --pushes 10
npm run budgets -- list acme
npm run budgets -- disable acme <budget id>
```

### How a run asks

The action, with `server-url` set, sends `POST /v1/decisions` before the run's expensive jobs start:

```http
POST /v1/decisions
Authorization: Bearer <the job's GitHub Actions OIDC token>
Idempotency-Key: gha-<run id>-<run attempt>
Content-Type: application/json

{"evidence": [{"kind": "co-author", "value": "noreply@anthropic.com"}]}
```

The token says which repository, branch, commit, event, actor and workflow the run is. The body can add two things that a token cannot say:

- An estimate, as `"estimateUsdMicros": 240000`. The action sends none yet.
- Up to 20 pieces of `evidence` of the agent the run is for. The server takes only the kinds `pull-request-author`, `commit-author` and `co-author` from a run, and leaves out any other. It works out again what each piece shows, as [docs/agents.md](../../docs/agents.md) describes. The action sends the list even when it is empty, because the list says that the action reads agent budgets. To a caller that sends no list, such as an action older than agent budgets, the answer leaves agent budgets out of `budgets`, as it could not read them; they count and stop its runs all the same.
 The server checks the token's signature against GitHub's published keys, its issuer, its expiry and its audience, and takes the account from `repository_owner_id`. The App has to be installed on the repository and not suspended.

In one transaction the server then:

1. Holds the larger of the caller's estimate and the average measured cost of the last 20 runs of the same workflow that ran to the end, so a low estimate cannot get a run past a budget. Runs that were cancelled or skipped, or that a budget stopped, are left out; when the workflow has no such run yet, the repository's other workflows stand in for it.
2. Counts the run's push, `<repository>:<branch>:<commit>`, once in each window, so the workflows one push starts, and their re-runs, are one push. For a pull request the branch and commit are its head's, from the run's `workflow_run` webhook, because its token names another commit: the merge commit GitHub makes for a `pull_request` run, and the default branch's latest commit for a `pull_request_target` run. Until that webhook is in, such a run counts as a push of its own. A pull request from a fork counts on `<fork>:<branch>`, and no pull request counts as the default branch, whatever its head branch is called.
3. Adds both to every budget that applies, those of the agent the run is for among them, in a fixed order. A blocking budget is changed only by a conditional `UPDATE` that fails when the run would pass it; then nothing of the run is kept and the answer is `block`. A warning budget takes the run and the answer says so.

The answer names the budget that decided, as `budget:<id>`, and explains itself in a sentence. It holds a reservation until the run finishes, and says which agent the run is for, with all the evidence behind it:

```json
{
  "id": "5f0c…", "verdict": "block", "rule": "budget:9a41…",
  "explanation": "This run would pass the daily budget of acme/app: $4.90 of $5.00 is used or held, and the run needs $0.24.",
  "reservation": null,
  "budgets": [{ "id": "9a41…", "scope": "repository", "period": "day", "onExceed": "block", "windowStart": "2027-01-02T00:00:00.000Z",
                "usedUsdMicros": 4900000, "limitUsdMicros": 5000000, "pushes": 7, "limitPushes": 20 }],
  "attribution": { "agent": "claude", "confidence": "likely",
                   "evidence": [{ "kind": "co-author", "value": "noreply@anthropic.com", "agent": "claude", "strength": "likely" }] }
}
```

### Which agent a run is for

The server takes the accounts and the branch from GitHub alone. The account that started the run and the branch come from the run's token. The account that started the attempt comes from the run's `workflow_run` webhook once that is in; on a first attempt both accounts are the same. The rest comes from what the run sends. The rules that turn the evidence into an answer are the CLI's and the action's, in [docs/agents.md](../../docs/agents.md), and a run that names no agent is `unknown`.

The answer is kept in `run_attribution` with the run attempt, the first time the attempt asks, so it is counted for one agent however often it asks. Other jobs of the run get the same answer.

A run counts in the budgets of the agent it is for. A run whose agent is `unknown` because its evidence points to more than one agent counts for `unknown` and for each of those agents, so that evidence for a second agent never takes a run out of the first one's budget. A run that nothing shows an agent for counts in no agent budget. When an agent budget stops a run or warns, the explanation ends with the agent and what shows it:

```
This push would pass the daily budget of agent claude in acme: 20 of 20 pushes are used. Agent: claude, likely: a commit is co-authored by noreply@anthropic.com.
```

A run attempt gets one answer. Asking again, from another job of the run or with another key, returns the first answer with `Idempotent-Replayed: true` and holds nothing more. A key that another run used is refused with 422, and so is a key of the action's form, `gha-<run id>-<run attempt>`, that names another run, so that no run can take the key of one that has yet to ask.

| Status | When |
|---|---|
| 200 | A decision, `allow`, `warn` or `block` |
| 400 | No `Idempotency-Key`, or a body that does not fit version 1 of the contract |
| 401 | No token, or one that is forged, expired, or made for another audience |
| 403 | The App is not installed on the repository, was uninstalled, or is suspended |
| 422 | The `Idempotency-Key` belongs to another run, or names one |
| 503 | GitHub's signing keys could not be fetched, or every connection stayed busy for too long, as when very many runs of one account ask at once. Nothing was kept, and `Retry-After` says when to ask again |

### What happens to a reservation

- **Committed at what the run cost.** When the `workflow_run` webhook says the run completed, the measured cost of its jobs replaces the estimate in every window it holds. A job whose webhook arrives later adds its cost.
- **Committed at the estimate.** A run that has not finished 6 hours after its decision counts as finished at what it holds, so a lost webhook cannot hold a budget forever. If the run's webhook comes later, the measured cost still takes its place.
- **Released.** `POST /v1/reservations/{id}/release`, with a token of the same run, gives back its dollars and its push, unless another run of the same push still counts it. What its jobs cost still counts once the run finishes, so a run that goes on after all is not free. A finished run cannot be released: what it cost stays counted.
- **Entered when it finishes.** A run attempt that held nothing counts at what its jobs cost, in every budget that applies to it, in the windows it started in: one that re-ran only its failed jobs, which leaves out the job that asks; a workflow without the action; and a run a budget stopped. It counts no push, as only a run that asks does. It counts for the agent it was counted for when it asked, or, when it never asked, for the one that the accounts and the branch in its `workflow_run` webhook show, together with what the run sent of its pull request and commits when an earlier attempt asked.

### Concurrency and tenants

Two decisions never both take the last of a limit: the tests run 50 at once against push limits, dollar limits, several budgets together, and two servers on separate connection pools, and none is ever passed. Runs of one push that ask and give back at the same time agree on which of them counts the push, so it is never counted twice or lost. Decisions on the same window wait for each other for a few milliseconds, so one busy window admits tens of runs a second; decisions on different windows do not wait. A decision that cannot start within 10 seconds, because every connection is busy with runs that wait their turn, is answered 503 with nothing kept. The action then asks once more, and after that its `failure-policy` decides.

A decision counts only in the budgets of the account and repository the token names, and a reservation id from a request is looked up only among the reservations of the run the token names; the tests try to read and release across accounts and across runs. Postgres row-level security as a second layer was considered for this phase and left for the dashboard, which is the first part of the server that takes an account from the caller; every table already carries `org_id` for it.

### Limits of this version

- Only tokens from github.com are taken. GitHub Enterprise Server and GitHub Enterprise Cloud with data residency sign with other issuers, which the server does not trust yet.
- The server decides only for runs that ask it. A workflow that leaves the action out, or a branch that changes the workflow, is not stopped by a budget, though what it costs counts in the budgets.
- The hold is only as good as the history. A workflow with no finished run yet holds what the repository's other workflows cost, and a repository with no finished run holds nothing, so the first runs of a new repository can pass a dollar budget together.
- When an installation goes from all repositories to selected ones, GitHub does not say which were left out, so the server goes on answering for them until the App can list its repositories, with the App enforcement of a later phase.
- An answer shows each budget that applied, with its usage, to the run that asked. An org budget's usage is therefore visible to the workflows of every repository the App is installed on, and an agent budget's to the runs of that agent.
- An agent budget is only as good as the evidence. The server does not see the shell a push came from, and whoever commits can leave out the trailers and the branch names an agent writes, so such a run counts for no agent. The account's, the repository's and the branch's budgets still count it.
- The server has no rate limit of its own. Put it behind a proxy that has one.

## Test it

The tests need a Postgres user that may create databases. Each test makes a database of its own and drops it at the end.

```sh
docker run -d --rm --name pushfuse-test-db -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:17-alpine
export TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres
npm run check --workspace @pushfuse/api   # types and tests
```

`test/action.test.ts` runs the action as it is built, `dist/action.js` at the root, against this server. After changing the action, run `npm run build` at the root first.

One test applies every migration and then asks Prisma for the difference from `prisma/schema.prisma`, so a schema change without its migration fails. To write the migration for a change, point `DATABASE_URL` at a database that has every migration so far, and run:

```sh
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

Save the output as `prisma/migrations/<timestamp>_<name>/migration.sql`. A migration that has run anywhere never changes.
