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
| `report` | Where the minutes went, from GitHub's run history: by branch, by workflow, by person, and what ran for nothing |
| `stop` | Lists everything that is queued or running, and cancels it with `--yes`, for when it is already going wrong |

`report` and `stop` need a token. They use `GITHUB_TOKEN`, `GH_TOKEN` or your `gh` login.

Every command exits with 0 when it is done, 1 when something is over a limit or left for you to do (the message says what), and 2 when it could not run. `fix` and `guard` without `--write` exit with 1 while they still have changes to make. So `pushfuse scan --max-usd 5` or `pushfuse guard` can fail a CI job.

### The hook stops the push, not the build

A run that never starts costs nothing. The hook works out which workflows this push would start, using the files that changed, your branch and path filters, the matrix and `if:` conditions. It adds the estimate to what this clone has already pushed. Over the limit, the push stops, and the agent reads what to do instead:

```text
pushfuse: push to "fix-login" stopped, because this would be push 11 to the branch in an hour, and the limit is 10.
This push would start 16 CI jobs, about $1.68.

What to do instead:
  1. Keep committing locally. Nothing is lost.
  2. Run the tests on this machine, and push once when they pass.
  3. If the push is needed now, stop and ask the person you work for. Only they should run "pushfuse reset".
```

Agents that work side by side in git worktrees share one budget.

### How pushfuse tells an agent from a person

The hook checks the shell's environment for these variables (the first one set wins):

| Environment variable | Name |
|---|---|
| `CLAUDECODE` | `claude-code` |
| `CURSOR_AGENT` | `cursor` |
| `CODEX_THREAD_ID` | `codex` |
| `CODEX_SANDBOX` | `codex` |
| `CODEX_CI` | `codex` |
| `GEMINI_CLI` | `gemini-cli` |
| `OPENCODE` | `opencode` |
| `PUSHFUSE_AGENT` | `agent` |

To mark any other coding tool as an agent, set `PUSHFUSE_AGENT=1` in the environment it runs commands in, for example:

```sh
PUSHFUSE_AGENT=1 my-agent
```

When an agent is detected, three things change:

- `only-agents: true` applies — pushes from a shell without any of these variables skip the hook check.
- `pushfuse reset` refuses to run (exit 2) and tells the agent to ask the person in charge.
- The blown-fuse message tells the agent to stop and ask the person it works for, instead of telling the user to run `pushfuse reset`.

Each counted push also records who made it, the agent's name or `person`, and `pushfuse status` lists them for each branch over the last 24 hours.

This is only a hint read from the environment, not a security check. The GitHub Action does not use it — it counts every workflow run.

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
- **To let one pull request through,** add the `pushfuse-override` label and re-run the job.

The action reads jobs for this branch first, then other runs from newest to oldest. Each page of up to 100 jobs costs one request. The `max-job-requests` input caps those requests at 100 by default, even on a busy branch. Set it to 0 to check only pushes. The run list is separate, so this budget never cuts the hourly push count short.

Job reads also stop when GitHub reports 200 or fewer requests left. When the action stops early, it still applies the limits to the jobs already read. The summary shows how many runs were counted in full and the `partial` output is `true`. A partial total can prove a limit was exceeded, but it cannot prove usage is under budget.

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

The action reads this file from your default branch, so a branch can't raise its own limit.

Run `pushfuse report` once, and the hook uses your real run times in place of the 5 minutes.

## What it can't do

- **The dollars are estimates.** They come from [GitHub's price list](https://docs.github.com/en/billing/reference/actions-runner-pricing) and leave out your plan's included usage, storage and Copilot. Your invoice has the final word.
- **The hook is a guard rail and not a lock.** An agent that wants to get past it can. Use the action too, and set a [GitHub budget](https://docs.github.com/en/billing/concepts/budgets-and-alerts) with "Stop usage" on as the last line.
- **Some things are only known at run time,** such as step outputs and matrices built by a script. Then pushfuse says "up to" or "at least", and why.
- **Pushes to your default branch** only count towards the limit for the whole repository when the action checks them, so a busy team can merge all day. The hook counts them like any other branch.
- **Scheduled and manual runs** are not counted by the hook. The action counts their cost.
- **When pushfuse can't decide, it lets the push through** and says why. A bug here should never keep you from your work.

## Can you trust the job count?

We compared pushfuse with the jobs GitHub really ran on 115 recent pull requests from 60 public projects. For 72 of them pushfuse gave one number, and 70 were right. For the other 43 it gave a range or a minimum, because something is only known at run time, and the real number always fitted. [What we compared, and where it was wrong](docs/accuracy.md)

## How common is this?

We scanned the workflows of 39 well-known open-source projects. In 35 of them, at least one job has no time limit, so it can run for 6 hours when it hangs. Those projects are public and pay nothing for standard runners. A private repository that copies their setup would. [See every project](https://rajak73.github.io/pushfuse/), or [the data and how to repeat it](docs/survey.md).

## What's next

- One budget for a whole organisation, with limits per team and per agent
- GitLab CI and Buildkite
- A message in Slack when a fuse blows

If one of these would help you, [open an issue](https://github.com/rajak73/pushfuse/issues) and say how you would use it. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to work on the code.

## Licence

[MIT](LICENSE)
