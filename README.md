# pushfuse

[![GitHub Marketplace](https://img.shields.io/badge/GitHub_Marketplace-pushfuse-c4470f?logo=github&logoColor=white)](https://github.com/marketplace/actions/pushfuse)
[![Release](https://img.shields.io/github/v/release/rajak73/pushfuse?label=release)](https://github.com/rajak73/pushfuse/releases/latest)
[![CI](https://github.com/rajak73/pushfuse/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rajak73/pushfuse/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**A fuse for your CI bill.** Coding agents push all day, and every push can start your whole GitHub Actions pipeline. pushfuse tells you what one push can cost, and stops the pushes when a branch goes over its budget.

![pushfuse scan shows what one push can cost, then the hook stops an agent's push](https://raw.githubusercontent.com/rajak73/pushfuse/main/docs/demo.svg)

In December 2026 a developer [reported a GitHub bill of about $35,000](https://news.sulat.com/2026/12/19/github-actions-agent-bill/) after coding agents triggered builds on personal projects. GitHub's budgets can stop spending for an account or a repository, which also stops everyone else's work. They can't stop one runaway branch. pushfuse can.

**[Check any public repository in your browser](https://rajak73.github.io/pushfuse/check/)**, with nothing to install.

## Quick start

You need Node 22 or newer. Run this inside any repository that uses GitHub Actions:

```sh
npx github:rajak73/pushfuse init
```

It shows what one push can cost, then every change it would make: time limits and cancel rules for your workflows, a `fuse` job in front of them, and a `pre-push` hook for this clone. Nothing changes until you say yes (or pass `--yes` in a script). Then commit the workflow changes and make `fuse` a required check.

It reads your workflow files and nothing else. It needs no token and no account, and sends nothing anywhere.

To take it one step at a time instead:

```sh
npx github:rajak73/pushfuse scan    # what one push can cost, and why
npx github:rajak73/pushfuse scan --here  # use this branch and its committed changes
npx github:rajak73/pushfuse fix     # show the missing time limits and cancel rules
npx github:rajak73/pushfuse arm     # stop runaway pushes from this clone
npx github:rajak73/pushfuse guard   # show how to stop them on GitHub too
```

`scan --here` uses the local copy of `origin/<branch>` to find the files in this push. On a feature branch it also assumes an open pull request and compares all its commits with the merge base of `origin/<default-branch>`. It never fetches. Uncommitted changes stay out of both file lists.

For a new branch the push files are unknown, so every push path filter counts as a match. The pull request can still have a known file list. The same fallback applies separately to each comparison if its history is missing or it changes more than 300 files. Use `scan --here --json` to see `scenario.files` and `scenario.prFiles` (`null` when unknown or inapplicable), plus the number of workflows excluded by path filters in `excludedWorkflows`.

To look at a repository without cloning it, name it: `npx github:rajak73/pushfuse scan vuejs/core`. This reads the files from GitHub. A public repository needs no token. A private one uses `GITHUB_TOKEN`, `GH_TOKEN` or your `gh` login.

## What it does

| Command | What you get |
|---|---|
| `init` | `scan`, `fix`, `guard` and `arm` in one go. It asks before it changes anything |
| `scan` | How many jobs one push starts, what they cost, and what makes them expensive. `scan owner/name` does the same for a repository on GitHub |
| `fix` | Adds `timeout-minutes` and `concurrency` where they are missing. It only inserts lines, and only with `--write` |
| `guard` | Puts the same limit in front of your jobs on GitHub. It only inserts lines, and only with `--write` |
| `arm` | A `pre-push` hook that stops a push once the branch or repository is over its limit |
| `disarm` | Removes the hook again |
| `status` | What this clone has pushed in the last 24 hours |
| `reset` | Starts the count again. It refuses to run in a shell that belongs to an agent |
| `report` | Where the minutes went, from GitHub's run history: by branch, by workflow, by who started it, by agent, and what ran for nothing. `--csv` gives a line per job |
| `reconcile` | The run history next to GitHub's billing report, day by day, so you can see how far the two are apart |
| `stop` | Lists everything that is queued or running, and cancels it with `--yes`, for when it is already going wrong |

`report`, `reconcile` and `stop` need a token. They use `GITHUB_TOKEN`, `GH_TOKEN` or your `gh` login. GitHub shows its billing report only to some tokens: see [Check the dollars against your invoice](#check-the-dollars-against-your-invoice).

Every command exits with 0 when it is done, 1 when something is over a limit or left for you to do (the message says what), and 2 when it could not run. `fix` and `guard` without `--write` exit with 1 while they still have changes to make. So `pushfuse scan --max-usd 5` or `pushfuse guard` can fail a CI job.

### The hook stops the push, not the build

A run that never starts costs nothing. The hook works out which workflows this push would start, using the files that changed, your branch and path filters, the matrix and `if:` conditions. It adds the estimate to what this clone has already pushed. Over the limit, the push stops, and the agent reads what to do instead:

```text
pushfuse: push to "fix-login" stopped, because this would be push 11 to the branch in an hour, and the limit is 10.
This push would start 16 CI jobs, about $1.68.
Dollars are estimated: the jobs the workflow files start, at GitHub's list prices of 2026-12-30, before the usage your plan includes.

What to do instead:
  1. Keep committing locally. Nothing is lost.
  2. Run the tests on this machine, and push once when they pass.
  3. If the push is needed now, stop and ask the person you work for. Only they should run "pushfuse reset".
```

Agents that work side by side in git worktrees share one budget.

### Which agent a push is for

With each push it counts, the hook records which agent the push is for and what shows it: the shell's environment, the branch name, and the addresses in the commits the push brings in, of their authors and in their `Co-authored-by:` trailers. A commit that a branch of a remote already has, such as one a merge takes from `main`, is not read again. pushfuse never guesses. When nothing shows one agent, it says `unknown`. It never names a person, and it keeps no person's name or address. [docs/agents.md](docs/agents.md) lists the agents pushfuse knows and how it decides.

`pushfuse status` shows each answer with its evidence:

```
Who pushed, and what shows it:
  3 pushes  claude, likely: the shell has CLAUDECODE set and a commit is co-authored by noreply@anthropic.com.
  1 push    unknown: nothing points to an agent.
```

How the hook treats a push depends only on the shell, because only the shell tells who will read what pushfuse prints. These variables mark a shell as an agent's:

| Environment variable | Agent |
|---|---|
| `CLAUDECODE` | `claude` |
| `CURSOR_AGENT` | `cursor` |
| `CODEX_THREAD_ID`, `CODEX_SANDBOX`, `CODEX_CI` | `codex` |
| `GEMINI_CLI` | `gemini` |
| `OPENCODE` | `opencode` |
| `PUSHFUSE_AGENT` | the name it is set to |

To mark any other coding tool as an agent, set `PUSHFUSE_AGENT` in the environment it runs commands in, to the agent's name, or to `1` when it has none. Give it the name of an agent, never a person's:

```sh
PUSHFUSE_AGENT=nightly-fixer my-agent
```

Any of these set to `0`, `false`, `no` or `off` counts as not set. `PUSHFUSE_AGENT=0` does not clear the others.

In an agent's shell, three things change:

- `only-agents: true` applies — pushes from any other shell skip the hook check.
- `pushfuse reset` refuses to run (exit 2) and tells the agent to ask the person in charge.
- The blown-fuse message tells the agent to stop and ask the person it works for, instead of telling the user to run `pushfuse reset`.

All of this is only a hint, not a security check: an agent can clear a variable or choose another branch name. The GitHub Action does not read the shell — it counts every workflow run.

### The action catches what the hook can't

A hook lives on one machine, and `git push --no-verify` skips it. The action checks the same limits on GitHub, from the real run history, before your expensive jobs start. `pushfuse guard --write` adds it to your workflows:

```yaml
jobs:
  fuse:
    runs-on: ubuntu-slim        # $0.002 a minute
    timeout-minutes: 3
    permissions:
      actions: read
      contents: read
      pull-requests: read
    steps:
      - uses: rajak73/pushfuse@v1    # or pin a commit

  test:
    needs: fuse                 # never starts when the fuse has blown
    runs-on: ubuntu-latest
    # ...
```

Jobs that already need another job are left as they are: GitHub skips a job when any job above it failed, so the fuse stops them too. A job whose `if:` calls `always()`, `failure()` or `cancelled()` runs anyway, and `guard` names it.

Two things to know:

- **Make `fuse` a required check.** GitHub skips the jobs behind a failed one, and [a skipped job may not block merging](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).
- **To let one pull request past its branch limits,** someone with write access adds the `pushfuse-override` label and re-runs the job. See [the override label](#the-override-label).

The action reads jobs for this branch first, then other runs from newest to oldest. Each page of up to 100 jobs costs one request. The `max-job-requests` input caps those requests at 100 by default, even on a busy branch. Set it to 0 to check only pushes. The run list is separate, so this budget never cuts the hourly push count short.

Job reads also stop when GitHub reports 200 or fewer requests left. When the action stops early, it still applies the limits to the jobs already read. The summary shows how many runs were counted in full and the `partial` output is `true`. A partial total can prove a limit was exceeded, but it cannot prove usage is under budget, so the action never reports it as under budget: see [When GitHub can't answer](#when-github-cant-answer).

Runs that never started, such as ones waiting for approval or with a broken workflow file, have nothing to bill, so their jobs are not read. Re-runs always are.

#### When GitHub can't answer

The `failure-policy` input says what the action does when it cannot see the whole history. It never lets a push through as under budget when it could not prove that: each of these ends with a `decision` of `warn` or `block`, and the summary says why.

| What happened | `reason` | `auto` (default) | `open` | `closed` |
|---|---|---|---|---|
| The rate limit for the token is used up, or a secondary limit is in force | `rate-limited` | block | warn | block |
| The token may not read the runs (401, 403, or 404 for the run list) | `forbidden` | block | warn | block |
| GitHub answered with a server error, or not at all, twice | `unavailable` | warn | warn | block |
| The history was cut short: `max-job-requests`, the 200-request reserve, or more than 1,000 runs in a day | `incomplete` | warn | warn | block |

A passed limit blocks under every policy, even when the history behind it is incomplete. `auto` stops when the check itself cannot run: a rate limit starts again within the hour, and the message says when, so re-run the job then. A missing permission is fixed once. A GitHub outage can last, so `auto` lets builds go on with a warning while it does. Use `closed` when no push may go unchecked, and give it enough `max-job-requests` for a busy day.

Before it gives up, the action tries a request once more after a server error or a dropped connection, and waits out a secondary rate limit when GitHub asks for 10 seconds or less.

#### Outputs

| Output | Values |
|---|---|
| `decision` | `allow`, `warn`, `block` or `require-approval`. The step fails on the last two. |
| `reason` | `within-limits`, `over-limit`, `override`, `budget-warning`, `rate-limited`, `forbidden`, `unavailable`, `incomplete` or `settings`. `budget-warning` is a [server budget](#one-budget-for-the-whole-account) that only warns |
| `blown` | `true` when a limit was passed and not lifted |
| `partial` | `true` when the history was not counted in full, or the server could not be asked |
| `agent` | Which agent the run is for, such as `copilot` or `dependabot[bot]`, or `unknown`. The summary says what shows it: see [docs/agents.md](docs/agents.md) |
| `agent-confidence` | `confirmed` when the account that started the run or this attempt is the agent's, `likely` when only the pull request, the commits or the branch show it, otherwise `unknown` |

#### The override label

When a pull request passes a branch limit, the action looks for the `override-label` on it, `pushfuse-override` unless you set another. The label lets the pull request through only when all of this holds:

- a person added it, not a bot and not an app acting for someone,
- that person has write access to the repository (admin, maintain or write; triage is not enough),
- they added it in the last 24 hours, and it is still on the pull request.

The label lifts the limits for the branch: the pushes an hour and the dollars for the branch. It never lifts `usd-per-day`, the limit for the whole repository. If GitHub cannot say who added the label or what access they have, the label does not count. Without a label, the `decision` is `require-approval` and the message says what is missing. A push with no pull request cannot be let through this way.

#### Inputs a branch can't loosen

A branch can change its own workflow files, and with them the inputs it passes to the action. So inputs may always tighten what the default branch sets, but they may loosen it only when the run uses the default branch's workflows: on the default branch itself, or when the `.github` folder of the commit is the same as the default branch's. Loosening means a higher limit than `.pushfuse.yml` (or the defaults when there is no file), `max-job-requests` under 100, `failure-policy: open`, or an `override-label` with another name. Otherwise those inputs are set aside, and the summary names them. The check costs two requests, and the action makes them only when an input loosens something.

#### One budget for the whole account

The limits above count one repository. With `server-url`, the action also asks a [PushFuse server](apps/api/README.md), which keeps budgets across every repository of an account: dollars, pushes or both in a calendar hour, day or month, for the account, for a repository, for each of its branches, or for an agent such as Claude or Copilot. The job has to be able to prove which run it is, so it needs `id-token: write`:

```yaml
    permissions:
      actions: read
      contents: read
      pull-requests: read
      id-token: write
    steps:
      - uses: rajak73/pushfuse@v1
        with:
          server-url: https://pushfuse.example.com
```

- **The server can only stop more.** The action asks it only when its own check lets the run through, and the stricter answer counts. A run the action stops asks nothing.
- **Every job of one run attempt gets the same answer.** The run holds what recent runs of its workflow cost in each budget until its jobs finish, and then what they really cost takes its place. Runs that do not ask count at what they cost too, such as a re-run of only the failed jobs, which leaves the job with the action out. The summary shows each budget with what is used or held.
- **`failure-policy` decides when the server can't answer,** as it does for GitHub:

  | What happened | `reason` | `auto` (default) | `open` | `closed` |
  |---|---|---|---|---|
  | The server refused the run (401 or 403), as when its GitHub App is not installed, or the job lacks `id-token: write` | `forbidden` | block | warn | block |
  | The server takes no more requests for now (429) | `rate-limited` | block | warn | block |
  | The server failed or did not answer, twice, or its answer does not fit the API | `unavailable` | warn | warn | block |

  GitHub gives no token to a pull request from a fork, and may give none to Dependabot's. Their authors can't change that, so it counts as `unavailable`.
- **The server is told which agent the run is for.** It takes the accounts and the branch from GitHub. From the action it takes only what the event shows of the pull request's author and the commits, and only pieces that point to an agent, never a person's name or address. [How the agent is found](docs/agents.md). An agent budget counts the runs of its agent, and the summary shows its row as `Agent claude today`.
- **Without `server-url` nothing changes.** The action sends nothing to anyone but GitHub.

## Limits

These are the defaults. To change them, add `.pushfuse.yml`:

```yaml
limits:
  pushes-per-hour: 10          # to one branch
  usd-per-branch-per-day: 20
  usd-per-day: 50              # the whole repository

assume-minutes: 5              # for jobs with no history yet
only-agents: false             # true: people can push as often as they like
public-repo: false             # true: standard runners are free
```

The action reads this file from your default branch, so a branch can't raise its own limit. The inputs of the action can lower the limits, and raise them only when the run uses the default branch's workflows, as [above](#inputs-a-branch-cant-loosen).

Run `pushfuse report` once, and the hook uses your real run times in place of the 5 minutes.

## Where the dollars come from

Every dollar figure says which of three kinds it is. pushfuse puts the kinds side by side, and never adds one to another.

| Kind | Where you see it | Worked out from |
|---|---|---|
| Estimated | `scan`, the hook, `status` | The jobs the workflow files would start, at GitHub's list prices |
| Measured | `report`, the action, `reconcile` | How long the jobs GitHub ran took, in whole minutes as GitHub bills them, at GitHub's list prices |
| Invoiced | `reconcile` | GitHub's billing usage report |

The list prices are a copy of [GitHub's price list](https://docs.github.com/en/billing/reference/actions-runner-pricing), and their version is the day they were copied, now `2026-12-30`. A version never changes once it is out: new prices get a new version. The `--json` output names the kind and the version, as in `"cost": { "source": "measured", "prices": "2026-12-30" }`, and so does every line of `report --csv`. The hook stores the version with each push it counts, and `status` says when the last 24 hours were counted with an older one.

Estimated and measured dollars are list prices before the minutes your plan includes, so they can be more than you pay.

### A spreadsheet of the report

```sh
pushfuse report --csv > jobs.csv
```

This prints a line for each job that GitHub billed, for the same `--days` and `--repo` as the report, and its `minutes` and `usd` columns add up to the report's totals. The columns are `started_at`, `repository`, `workflow`, `workflow_path`, `run_id`, `run_attempt`, `event`, `branch`, `head_repository`, `actor`, `job`, `runner`, `minutes`, `usd`, `outdated_minutes` and `outdated_usd` (what ran after a newer push had replaced the run), `source`, `prices`, and last `agent`, `agent_confidence` and `agent_evidence`: which agent the run is for, how sure that is, and what shows it, as in `copilot, confirmed: the run was started by Copilot.` The agent comes from the accounts that started the run and this attempt, the branch, and the address and trailers of the run's commit, as [docs/agents.md](docs/agents.md) explains.

A cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a `'` in front, so that a spreadsheet shows it as text and never runs it as a formula. As in the report, the dollars of a public repository show what a private one would pay.

### Check the dollars against your invoice

`reconcile` reads GitHub's [billing usage report](https://docs.github.com/en/rest/billing/usage) and puts it next to the run history, day by day:

```text
$ pushfuse reconcile --days 3

acme/api, 2026-12-29 to 2026-12-31, in UTC days
                     Measured         Invoiced   Charged
  2026-12-29   120 min  $0.72   120 min  $0.72     $0.00
  2026-12-30    96 min  $1.58    96 min  $1.58     $1.58
  2026-12-31    61 min  $0.37    75 min  $0.45     $0.45
  Total        277 min  $2.67   291 min  $2.75     $2.03

GitHub invoiced $0.08 more than the run history shows. The history has no runs created before 2026-12-28 18:00 UTC or runs deleted since.
All Actions minutes of acme in these days: $9.40 at list price, $6.10 charged.

Dollars are measured: how long the jobs GitHub ran took, at GitHub's list prices of 2026-12-30, before the usage your plan includes. A job counts on the UTC day it finished.
Invoiced dollars come from GitHub's billing usage report. "Invoiced" is at list price, "Charged" after the usage your plan includes.
```

- It covers whole UTC days before today: 7 by default, up to 31 with `--days`. Today is left out, because its usage is still coming in.
- A job counts on the day it finished. The run history starts 6 hours before the first day, because GitHub stops a job on its own runners after 6 hours: the jobs of a run that started late the day before still count.
- "Invoiced" is at list price, "Charged" after the minutes your plan includes.
- GitHub shows the report only to an owner or billing manager of an organization, or to the person whose account it is, and only with a classic token: fine-grained tokens don't work. For a personal account the token needs the `user` scope, which `gh auth refresh -h github.com -s user` adds to your `gh` login. When GitHub refuses, pushfuse says which scope GitHub asked for.
- Storage and other usage that isn't minutes are shown apart, because job times can't show them.
- `--json` prints every day and total, with the account's minutes across all its repositories.

## What it can't do

- **Estimated and measured dollars are list prices.** They leave out your plan's included usage, storage and Copilot. Your invoice has the final word, and `reconcile` shows how far the two are apart.
- **`reconcile` has been checked against GitHub's documentation, not yet against a real report.** GitHub doesn't document how the report names products, SKUs and repositories, so pushfuse matches them loosely and counts each row it can't read. When the numbers look wrong, please open an issue with the field names, not the amounts.
- **The hook is a guard rail and not a lock.** An agent that wants to get past it can. Use the action too, and set a [GitHub budget](https://docs.github.com/en/billing/concepts/budgets-and-alerts) with "Stop usage" on as the last line.
- **Some things are only known at run time,** such as step outputs and matrices built by a script. Then pushfuse says "up to" or "at least", and why.
- **Pushes to your default branch** only count towards the limit for the whole repository when the action checks them, so a busy team can merge all day. The hook counts them like any other branch.
- **Scheduled and manual runs** are not counted by the hook. The action counts their cost.
- **The action cannot know what the jobs of this push will cost** before they run. It compares what GitHub has already billed in the last 24 hours, with running jobs billed up to now. The hook adds its estimate for the push.
- **The 24 hours are counted by when a run was created.** A long run that started before the window is not counted, nor one started long after its push.
- **Runner labels that GitHub's price list doesn't have** are priced as the smallest paid runner, also in public repositories, and the summary says which ones were guessed. Put `self-hosted` in `runs-on` for your own machines, and they cost nothing.
- **The override label trusts write access.** A tool that acts with a person's own token counts as that person. Give agents a token without write access, or a GitHub App, whose labels never count.
- **A branch that changes its workflow can still remove the fuse.** Inputs can't raise the limits, but the jobs run from the branch's workflow. A required `fuse` check stops the merge, and a [GitHub budget](https://docs.github.com/en/billing/concepts/budgets-and-alerts) stops the spending.
- **There is no PushFuse server to set `server-url` to yet.** Nobody hosts one, and the code in `apps/` is proprietary: it may be run only under an agreement with its owner, as [its licence](apps/api/LICENSE) says. The server trusts OIDC tokens from github.com only, and budgets are set from the command line until there is a dashboard. [What it does and doesn't do](apps/api/README.md#limits-of-this-version).
- **The hook lets a push through when it can't decide,** and says why. A bug there should never keep you from your work. The action follows `failure-policy`, above.

## Can you trust the job count?

We compared pushfuse with the jobs GitHub really ran on 115 recent pull requests from 60 public projects. For 72 of them pushfuse gave one number, and 70 were right. For the other 43 it gave a range or a minimum, because something is only known at run time, and the real number always fitted. [What we compared, and where it was wrong](docs/accuracy.md)

## How common is this?

We scanned the workflows of 39 well-known open-source projects. In 35 of them, at least one job has no time limit, so it can run for 6 hours when it hangs. Those projects are public and pay nothing for standard runners. A private repository that copies their setup would. [See every project](https://rajak73.github.io/pushfuse/), or [the data and how to repeat it](docs/survey.md).

## What's next

- Limits per team and per agent on the server, and a dashboard to set them
- GitLab CI and Buildkite
- A message in Slack when a fuse blows

If one of these would help you, [open an issue](https://github.com/rajak73/pushfuse/issues) and say how you would use it. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to work on the code.

## Licence

[MIT](LICENSE), for the CLI, the action and everything else outside `apps/`. The PushFuse server in `apps/` is proprietary. [LICENSING.md](LICENSING.md) shows where the line runs and how the build keeps it.
