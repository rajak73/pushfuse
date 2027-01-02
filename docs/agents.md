# Which agent a push or a run is for

pushfuse says which coding agent made a push or started a run, and always says what shows it. When nothing shows one agent, it says `unknown`. It never guesses a name, and it never names a person.

## What counts as evidence

| Evidence | Where it comes from | How sure |
|---|---|---|
| The account that started the run | GitHub | confirmed |
| The account that started this attempt of the run | GitHub | confirmed |
| The account that opened the pull request | GitHub | likely |
| The address of a commit's author | whoever commits | likely |
| The address in a `Co-authored-by:` trailer of a commit | whoever commits | likely |
| The branch name | whoever pushes | likely |
| An environment variable in the shell that pushes | the agent, or you | likely |

GitHub decides who started a run, so those accounts are confirmed evidence. An account whose login ends in `[bot]` belongs to a GitHub App, and every GitHub App counts as an agent: Copilot and Claude, but also Dependabot and `github-actions[bot]`. A person's account is no evidence at all, because a person's account can be driven by an agent.

GitHub also says who opened a pull request, but anyone who may push to its branch starts runs on it, so its author is only likely. Anyone who commits or pushes can write a commit's address, a trailer, a branch name or a variable, so those are only likely too.

From a push, the hook reads the commits the push brings in: those on no branch of any remote the clone knows, and not on the branch's tip at the remote. A commit that a merge, a rebase or a fork takes from a remote's branch was brought in by an earlier push, so it is not read again.

On a PushFuse server the accounts and the branch come from GitHub alone. The account that started the run and the branch come from the run's OIDC token. The account that started the attempt comes from the `workflow_run` webhook once that is in. On a first attempt both accounts are the same. A run may send the rest: who opened the pull request and what its commits show. The server works out again what each piece shows, so a run cannot name an account or claim an agent its evidence does not show. On a re-run whose webhook is not in yet, the server can know less than the job does. The action's summary then shows both answers.

On a PushFuse server a budget can count the runs of one agent, or of each agent on its own. A run counts for the agent it is for. A run whose answer is `unknown` counts for `unknown` and for every agent its evidence names, so that evidence for a second agent never takes a run out of the first one's budget. A run with no evidence counts for no agent. A budget names its agent the way `PUSHFUSE_AGENT` does, by its id or its login: `claude`, `claude[bot]` and `Claude` are one agent.

The evidence never holds a person's name or address. From a commit, pushfuse reads only the address, and keeps it only when it is an agent's. A trailer line with more than one address names no one, since one of them could be a person's. A value with a space, a control character or a character that changes how text shows, such as one that turns it around, is not read, so no value can pass for more than one piece of evidence or show as something else.

## How the answer is reached

1. When the account that started the run is an agent's, that agent is the answer, and it is confirmed.
2. Otherwise, when the likely evidence names one agent, that agent is the answer. It is confirmed when the account that started this attempt is the same agent's, and likely when it is not.
3. Otherwise, when the account that started this attempt is an agent's, that agent is the answer, and it is confirmed. An app that starts a person's run again names it only here, so a retry never takes a run from the agent it is for.
4. Otherwise the answer is `unknown`: when a step finds more than one agent, when the evidence only shows that some agent is at work (`PUSHFUSE_AGENT=1`), or when there is no evidence.

Evidence that does not agree with the answer is shown too, as "also seen". Each answer comes with the evidence behind it:

```
copilot, confirmed: the run was started by Copilot. Also seen: the pull request was opened by Copilot and the branch is copilot/fix-the-parser.
unknown: the evidence points to more than one agent: the shell has CURSOR_AGENT set and a commit is co-authored by noreply@anthropic.com.
unknown: nothing points to an agent.
```

An answer keeps at most 20 pieces of evidence. When there are more, it keeps those that give the same answer as all of them, and at least one for every known agent they name, so that no amount of evidence can hide one.

An answer that was written down, such as a line of the hook's ledger, is worked out again from its evidence when it is read. A line edited by hand cannot name an agent that its evidence does not show, and a ledger line cannot claim an account, because a push shows none.

## The agents pushfuse knows

| Agent | GitHub account | Commit address | Branch | Environment variable |
|---|---|---|---|---|
| `copilot` | `Copilot` | the no-reply address of `Copilot` | `copilot/` | |
| `claude` | `claude[bot]` | `noreply@anthropic.com` | `claude/` | `CLAUDECODE` |
| `codex` | `chatgpt-codex-connector[bot]` | `noreply@openai.com` | `codex/` | `CODEX_THREAD_ID`, `CODEX_SANDBOX`, `CODEX_CI` |
| `cursor` | `cursor[bot]` | `cursoragent@cursor.com` | `cursor/` | `CURSOR_AGENT` |
| `devin` | `devin-ai-integration[bot]` | the no-reply address of its account | `devin/` | |
| `jules` | `google-labs-jules[bot]` | the no-reply address of its account | | |
| `opencode` | `opencode-agent[bot]` | `noreply@opencode.ai`, `opencode@opencode.ai` | `opencode/` | `OPENCODE` |
| `gemini` | `gemini-code-assist[bot]` | `gemini-code-assist@google.com` | | `GEMINI_CLI` |
| `amp` | | `amp@ampcode.com` | | |
| `aider` | | `aider@aider.chat` | | |

Any other GitHub App is an agent of its own, named by its login, such as `dependabot[bot]`, and so is the no-reply address that holds its login, such as `49699333+dependabot[bot]@users.noreply.github.com`. An address that more than one product writes, such as `noreply@google.com`, names no agent.

For any other agent, set `PUSHFUSE_AGENT` in the shell it runs commands in. Set it to the agent's name, such as `PUSHFUSE_AGENT=nightly-fixer`, or to `1` when it has none:

```sh
PUSHFUSE_AGENT=nightly-fixer my-agent
```

A name starts with a letter or a digit, and has at most 39 letters, digits, `.`, `_` and `-`, with `[bot]` at the end if you like. Capital letters are read as small ones. Anything else counts as `1`, and so do `unknown` and `agent`. The name of a known agent, or its login, names that agent: `PUSHFUSE_AGENT=claude[bot]` is `claude`. Give it the name of an agent, never a person's.

`0`, `false`, `no` and `off` count as not set, for this variable and for the others in the table. `PUSHFUSE_AGENT=0` does not clear the others: a shell with `CLAUDECODE=1` is still Claude's.

## How the table was checked

On 2 January 2027:

- **Accounts.** Each account in the table exists on GitHub and has the type `Bot`. `Copilot` is the account of the Copilot coding agent. There is no account called `copilot-swe-agent[bot]`, though Copilot's trailers use that name. Their address still carries the login `Copilot`.
- **Runs.** On recent pull requests of Copilot, Claude, Devin, Jules and Cursor, the run's `actor` was the agent's account. The account that started the attempt, `triggering_actor`, was often the person who approved the run. The OIDC token of a run has `actor` and no `triggering_actor`.
- **Commits.** The Copilot coding agent commits as the person who asked, with `Co-authored-by: copilot-swe-agent[bot] <…+Copilot@users.noreply.github.com>`. Claude writes `Co-Authored-By: Claude … <noreply@anthropic.com>`. The other addresses are the ones in the `Co-authored-by:` trailers of public commits, counted by address.
- **Branches.** Many pull requests come from branches that start with each prefix. Since 15 December 2026 there were about 2,700 for `opencode/` and about 3.7 million for `claude/`. Of the latest 20 for each prefix, nearly all were opened by a person, after the agent had pushed the branch. That is why a branch is only likely evidence.

No name or address of a person was kept from this work, only the formats and the counts.
