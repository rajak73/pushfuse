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
export PUSHFUSE_WEBHOOK_SECRET=...       # the GitHub App's webhook secret
npm run generate                         # the Prisma client, into src/generated
npm run migrate                          # prisma migrate deploy
npm start
```

| Variable | Needed | What it is |
|---|---|---|
| `DATABASE_URL` | yes | The Postgres database |
| `PUSHFUSE_WEBHOOK_SECRET` | yes | The GitHub App's webhook secret, at least 16 characters |
| `PUSHFUSE_WORKER` | no | `on` unless set: this process also works through the webhook queue. Any number of processes may, and `off` leaves it to others |
| `HOST` | no | Where to listen, `0.0.0.0` unless set |
| `PORT` | no | `3000` unless set |
| `LOG_LEVEL` | no | `info` unless set. Logs never hold an `Authorization`, `Cookie` or signature header |

`GET /v1/health` answers `{"status":"ok"}` while the process runs. It does not ask the database.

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

Other events are marked done and change nothing. A delivery that fails is tried again after 30 seconds, then twice as long each time up to an hour; after 8 attempts, or at once when the payload lacks a field the server needs, it is left as `failed` with the reason in `webhook_delivery.error`. To try one again:

```sql
UPDATE webhook_delivery SET status = 'pending', attempts = 0, next_attempt_at = now() WHERE delivery_id = '<X-GitHub-Delivery>';
```

GitHub does not resend a delivery the server could not take, for example while the database was down. Redeliver those from the App's **Advanced** settings; the ones already stored stay stored once.

The cost ledger, `cost_entry`, is append-only: the database refuses to change a row. Deleting an account's rows still works.

## Test it

The tests need a Postgres user that may create databases. Each test makes a database of its own and drops it at the end.

```sh
docker run -d --rm --name pushfuse-test-db -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:17-alpine
export TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres
npm run check --workspace @pushfuse/api   # types and tests
```

One test applies every migration and then asks Prisma for the difference from `prisma/schema.prisma`, so a schema change without its migration fails. To write the migration for a change, point `DATABASE_URL` at a database that has every migration so far, and run:

```sh
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

Save the output as `prisma/migrations/<timestamp>_<name>/migration.sql`. A migration that has run anywhere never changes.
