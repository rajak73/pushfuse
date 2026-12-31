# What one push can cost in 39 well-known projects

We ran `pushfuse scan` on the workflows of 40 popular open-source projects. One starts no GitHub-hosted jobs on a pull request, which leaves 39. We picked them because they are well known, so this is not a random sample. [See the same numbers as a page you can sort.](https://rajak73.github.io/pushfuse/)

The table is from 1 January 2027, with pushfuse 1.0.0. A first run on 24 December 2026 gave the same five results.

**These projects do not pay these amounts.** They are public, and standard runners are free for public repositories. The dollars show what a private repository with the same workflows would be exposed to.

- Repositories where a push to a pull request starts hosted jobs: 39
- At least one job without a time limit: 35 of 39
- No job with a time limit at all: 21 of 39
- Some runs keep going after a newer push: 31 of 39
- Middle value for one push: 24 jobs, $33.12 at worst

| Repository | Jobs per push | Without a time limit | At 5 minutes a job | If every job hangs |
|---|---:|---:|---:|---:|
| pydantic/pydantic | 65 | 65 | $5.23 | $376.20 |
| tokio-rs/tokio | 84 | 83 | $4.68 | $334.86 |
| drizzle-team/drizzle-orm | 133 | 133 | $3.99 | $287.28 |
| gin-gonic/gin | 23 | 23 | $3.49 | $251.28 |
| jestjs/jest | 35 | 35 | $2.57 | $185.04 |
| fastify/fastify | 27 | 27 | $1.76 | $126.72 |
| eslint/eslint | 35 | 35 | $1.38 | $99.36 |
| sharkdp/bat | 24 | 23 | $1.34 | $94.38 |
| expressjs/express | 29 | 29 | $1.11 | $79.92 |
| astral-sh/ruff | 55 | 29 | $1.88 | $79.82 |
| reduxjs/redux | 35 | 35 | $1.05 | $75.60 |
| BurntSushi/ripgrep | 23 | 23 | $1.03 | $74.16 |
| cli/cli | 11 | 11 | $0.93 | $66.96 |
| prisma/prisma | 29 | 24 | $0.90 | $54.57 |
| pallets/flask | 14 | 14 | $0.72 | $51.84 |
| mochajs/mocha | 42 | 22 | $1.26 | $49.86 |
| charmbracelet/bubbletea | 10 | 10 | $0.54 | $38.88 |
| withastro/astro | 36 | 12 | $2.62 | $36.78 |
| prettier/prettier | 38 | 12 | $2.39 | $34.08 |
| junegunn/fzf | 6 | 6 | $0.46 | $33.12 |
| webpack/webpack | 56 | 1 | $2.58 | $31.17 |
| honojs/hono | 13 | 13 | $0.41 | $29.52 |
| pytest-dev/pytest | 33 | 2 | $2.59 | $27.09 |
| vuejs/core | 12 | 12 | $0.38 | $26.67 |
| psf/requests | 58 | 6 | $6.50 | $25.60 |
| rails/rails | 10 | 10 | $0.30 | $21.60 |
| hashicorp/terraform | 8 | 8 | $0.24 | $17.28 |
| trpc/trpc | 22 | 7 | $0.66 | $16.68 |
| colinhacks/zod | 6 | 6 | $0.18 | $12.96 |
| sindresorhus/got | 6 | 6 | $0.18 | $12.96 |
| encode/httpx | 5 | 5 | $0.15 | $10.80 |
| vitest-dev/vitest | 24 | 2 | $1.12 | $10.23 |
| vitejs/vite | 13 | 6 | $0.63 | $8.55 |
| gohugoio/hugo | 3 | 3 | $0.11 | $7.92 |
| fastapi/fastapi | 35 | 1 | $2.55 | $6.79 |
| serde-rs/serde | 22 | 0 | $0.74 | $6.66 |
| laravel/framework | 64 | 0 | $2.29 | $6.59 |
| django/django | 17 | 0 | $0.57 | $6.51 |
| sveltejs/svelte | 9 | 0 | $0.57 | $1.59 |

## How to read it

- The push is to a branch with an open pull request, and every path filter counts as matching.
- "If every job hangs" means each job runs until GitHub stops it. That is 6 hours when a workflow sets no limit. It is a ceiling and not a forecast.
- "At 5 minutes a job" is a flat guess, because we did not measure how long these jobs take.
- "Without a time limit" means that the job has no `timeout-minutes`. A limit on a single step does not count.
- Jobs on self-hosted runners, on runners rented from other companies, and in other repositories are left out of the job counts.

To repeat it, clone the projects into one folder as `owner_name` and run `npm run build && node scripts/survey.mjs <folder>`. When you change the table, run `npm run page` to update the page.
