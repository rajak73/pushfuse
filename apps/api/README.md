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
npm run generate                         # the Prisma client, into src/generated
npm run migrate                          # prisma migrate deploy
npm start
```

| Variable | Needed | What it is |
|---|---|---|
| `DATABASE_URL` | yes | The Postgres database |
| `HOST` | no | Where to listen, `0.0.0.0` unless set |
| `PORT` | no | `3000` unless set |
| `LOG_LEVEL` | no | `info` unless set. Logs never hold an `Authorization`, `Cookie` or signature header |

`GET /v1/health` answers `{"status":"ok"}` while the process runs. It does not ask the database.

Errors are `application/problem+json`, as [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) describes. A 500 says only that the server failed, and the error goes to the log.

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
