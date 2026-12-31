# How often the job counts are right

pushfuse reads your workflow files and says how many jobs one push will start. To see if that is true, we compared it with jobs that GitHub really ran, on recent pull requests of public projects.

When nothing in the workflow depends on run time, pushfuse gives one number. When something does, such as a step output or a matrix that a script builds, it gives a range and says why.

| 1 January 2027 | Pull requests | One number given | Right | Range given | Inside the range |
|---|---:|---:|---:|---:|---:|
| 40 projects we had never looked at | 56 | 28 | 26 | 28 | 28 |
| The 39 projects in [our survey](survey.md) | 59 | 44 | 44 | 15 | 15 |

The first row is the fair one. We used pull requests from the 39 surveyed projects to find and fix mistakes, so pushfuse should do well there. We chose the 40 others before we ran it on them, and changed nothing about the counting because of what we saw.

## Where it was wrong

Both misses are in [rust-lang/cargo](https://github.com/rust-lang/cargo), and have the same cause. One job there comes from a workflow that is not in the repository. pushfuse only sees the workflows of the repository and the ones they call.

## A range can be wide

- 11 of the 43 ranges have no upper end, because a script builds the list of jobs. For celery/celery, pushfuse counted 40 jobs and said that there may be more. GitHub ran 555.
- For the others, the real number was often near one end. pypa/pip starts 5 to 38 jobs. One pull request ran 5, and another ran 37.

## What we compared

- Up to two pull requests from each project, the most recently updated ones that fit the rules below. That gave results for 60 of the 79 projects.
- Only pull requests by people, because many workflows treat bots differently.
- Only pull requests where every run ended well. After a failure, GitHub skips the jobs that were waiting, and the count says nothing.
- Only when the workflow files are the same today as on the day of the run. We added this rule after a first try, where containerd/containerd looked wrong because its workflow had changed since.
- We gave pushfuse the names of the changed files, as the git hook does. The survey and the [browser check](https://rajak73.github.io/pushfuse/check/) don't have them, and assume that every path filter matches.
- This checks how many jobs start. It does not check how long they take, so it says nothing about the dollar estimates.

## Repeat it

```sh
GH_TOKEN=$(gh auth token) node scripts/accuracy.mjs 2 result.json                 # the surveyed projects
GH_TOKEN=$(gh auth token) node scripts/accuracy.mjs 2 result.json owner/name ...  # any others
```

It only reads. The answers change from day to day, because the projects do.

The 40 other projects were: nestjs/nest, facebook/react, remix-run/react-router, babel/babel, rollup/rollup, parcel-bundler/parcel, axios/axios, tailwindlabs/tailwindcss, storybookjs/storybook, pnpm/pnpm, yarnpkg/berry, denoland/deno, nodejs/undici, socketio/socket.io, numpy/numpy, pandas-dev/pandas, scikit-learn/scikit-learn, scrapy/scrapy, celery/celery, psf/black, python-poetry/poetry, pypa/pip, aio-libs/aiohttp, fastapi/typer, helix-editor/helix, clap-rs/clap, rust-lang/cargo, hyperium/hyper, starship/starship, alacritty/alacritty, prometheus/prometheus, grafana/k6, etcd-io/etcd, containerd/containerd, docker/compose, go-gitea/gitea, caddyserver/caddy, spf13/cobra, symfony/symfony and rubocop/rubocop.

If pushfuse counts your repository wrongly, [open an issue](https://github.com/rajak73/pushfuse/issues/new) with the workflow and what GitHub did.
