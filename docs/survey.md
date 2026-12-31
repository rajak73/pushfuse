# What one push can cost in 39 well-known projects

We ran `pushfuse scan` on the workflows of 40 popular open-source projects. One starts no GitHub-hosted jobs on a pull request, which leaves 39. We picked them because they are well known, so this is not a random sample. [See the same numbers as a page you can sort.](https://rajak73.github.io/pushfuse/)

The table is from 1 January 2027, with pushfuse 1.1.0. We corrected it that day. pushfuse 1.0.0 skipped workflows in other repositories, counted workflows that are switched off on GitHub, and read some matrices wrongly. With those mistakes, the table said that 21 projects have no limit at all, and $33.12 for the middle project. [How often the job counts are right](accuracy.md)

**These projects do not pay these amounts.** They are public, and standard runners are free for public repositories. The dollars show what a private repository with the same workflows would be exposed to.

- Repositories where a push to a pull request starts hosted jobs: 39
- At least one job without a time limit: 35 of 39
- No job with a time limit at all: 20 of 39
- Some runs keep going after a newer push: 31 of 39
- Middle value for one push: 24 jobs, $31.11 at worst

| Repository | Jobs per push | Without a time limit | At 5 minutes a job | If every job hangs |
|---|---:|---:|---:|---:|
| pydantic/pydantic | 60 | 60 | $4.76 | $342.72 |
| tokio-rs/tokio | 84 | 83 | $4.68 | $334.86 |
| gin-gonic/gin | 23 | 23 | $3.49 | $251.28 |
| charmbracelet/bubbletea | 40 | 32 | $3.60 | $242.64 |
| drizzle-team/drizzle-orm | 100 | 100 | $3.00 | $216.00 |
| jestjs/jest | 47 | 47 | $2.93 | $210.96 |
| fastify/fastify | 29 | 29 | $1.79 | $128.88 |
| eslint/eslint | 41 | 41 | $1.53 | $110.16 |
| sharkdp/bat | 24 | 23 | $1.34 | $94.38 |
| expressjs/express | 29 | 29 | $1.11 | $79.92 |
| reduxjs/redux | 35 | 35 | $1.05 | $75.60 |
| BurntSushi/ripgrep | 23 | 23 | $1.03 | $74.16 |
| cli/cli | 11 | 11 | $0.93 | $66.96 |
| prisma/orm | 30 | 25 | $0.90 | $54.57 |
| astral-sh/ruff | 58 | 24 | $1.76 | $54.32 |
| pallets/flask | 14 | 14 | $0.72 | $51.84 |
| mochajs/mocha | 42 | 22 | $1.26 | $49.86 |
| prettier/prettier | 39 | 13 | $2.39 | $34.08 |
| withastro/astro | 32 | 12 | $1.90 | $32.46 |
| webpack/webpack | 55 | 1 | $2.55 | $31.11 |
| honojs/hono | 13 | 13 | $0.41 | $29.52 |
| pytest-dev/pytest | 33 | 2 | $2.59 | $27.09 |
| psf/requests | 58 | 6 | $6.50 | $25.60 |
| rails/rails | 10 | 10 | $0.30 | $21.60 |
| hashicorp/terraform | 8 | 8 | $0.24 | $17.28 |
| vuejs/core | 8 | 8 | $0.24 | $16.59 |
| trpc/trpc | 21 | 6 | $0.63 | $14.52 |
| sindresorhus/got | 6 | 6 | $0.18 | $12.96 |
| junegunn/fzf | 5 | 5 | $0.15 | $10.80 |
| colinhacks/zod | 5 | 5 | $0.15 | $10.80 |
| encode/httpx | 5 | 5 | $0.15 | $10.80 |
| vitest-dev/vitest | 24 | 2 | $1.12 | $10.23 |
| vitejs/vite | 13 | 6 | $0.63 | $8.55 |
| gohugoio/hugo | 3 | 3 | $0.11 | $7.92 |
| fastapi/fastapi | 35 | 1 | $2.55 | $6.79 |
| serde-rs/serde | 22 | 0 | $0.74 | $6.66 |
| django/django | 16 | 0 | $0.54 | $6.15 |
| laravel/framework | 64 | 0 | $2.26 | $4.43 |
| sveltejs/svelte | 9 | 0 | $0.57 | $1.59 |

## How to read it

- The push is to a branch with an open pull request, and every path filter counts as matching.
- "If every job hangs" means each job runs until GitHub stops it. That is 6 hours when a workflow sets no limit. It is a ceiling and not a forecast.
- "At 5 minutes a job" is a flat guess, because we did not measure how long these jobs take.
- "Without a time limit" means that the job has no `timeout-minutes`. A limit on a single step does not count.
- Jobs that may be skipped are counted, when that depends on something only known at run time.
- Jobs on self-hosted runners and on runners rented from other companies are left out of the job counts.

To repeat it, run `node scripts/survey.mjs` in a clone of this repository. It reads the workflows from GitHub and needs no token. When you change the table, run `npm run page` to update the page.
