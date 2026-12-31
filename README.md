# harness-skills

Global rules for development agents (Claude Code, Codex, GitHub Copilot, Antigravity)
that work in parallel on the same projects, on the same machine.

- `rules/AGENTS.md`: the rules, the single source of truth.
- `bin/agents-coord`: coordination between harnesses (sessions, task claiming,
  merge lock, direct merge or pull request).
- `bin/agents-relay`: automatic hand-off of work between Claude Code and Antigravity
  when usage limits are close.
- `install.sh`: copies the rules into each harness's global file.
- `01-req.md`: the requirements the rules come from.

> **Language note:** the rules text (`rules/AGENTS.md`, `rules/models.md`) and the CLI messages
> of `agents-coord` and `agents-relay` are in Italian. Tier names are the literal values
> `frontier`, `standard` and `veloce` (Italian for "fast"), as the commands expect them.

<p align="center">
  <img src="docs/img/harness-loop.svg" alt="The harness-skills loop: eight phases arranged in a circle, from startup to handoff, with the shared rules at the center" width="900">
</p>

## What it is for

Development agents (Claude Code, Codex, GitHub Copilot, Antigravity) work well on their own and
become a problem when they work together: they step on each other's files, forget what the
previous session did, burn the quota of the most expensive model on jobs a smaller model would do
better, and each has its own rules, written in a different place.

harness-skills is the common layer that makes them work as a team:

- **A single source of truth.** `rules/AGENTS.md` holds the rules (security by design,
  language, `.gitignore`, local testing, commit identity, when to merge). `install.sh` writes
  them into each harness's global file: everyone follows the same rules, with no copies to
  keep in sync.
- **Coordinated work.** Every session registers itself; every task is claimed with an atomic
  operation and worked on in its own worktree and branch; merges go through a lock. Two agents
  never touch the same task or the same file.
- **The right model at the right cost.** The rules reason in *tiers* (frontier, standard,
  fast), not model names. A personal table maps tiers to the models in your own plan and says
  what to do when quota runs out. Hard work goes to strong models, mechanical work to fast ones.
- **Continuity survives sessions.** Plan and handoff live in the repository: whoever comes
  next (another agent, another machine, you tomorrow) restarts from there, not from scratch.
- **Security is not optional.** Secrets stay out of the repository, free models never touch
  sensitive tasks, review is mandatory before merge, and less secure choices need explicit,
  recorded approval.

## How it manages harnesses

Each harness has its own format for global instructions, and harness-skills treats them all
the same way, without requiring anything special from any of them.

| Mechanism | What it does |
|---|---|
| **Installation** (`install.sh`) | Writes the rules in a delimited block in the global file of Claude Code, Codex, Copilot and Antigravity/Gemini, leaving the rest of the file untouched; makes a backup on first change; is idempotent and verifiable with `--check`. |
| **Session registry** (`agents-coord`) | Each session registers with its harness and model and keeps a heartbeat; after 30 minutes of silence its tasks become available again. State lives in `.git/` (shared by all worktrees, never versioned). |
| **Task claiming** | `next` atomically assigns the first ready task in the plan (dependencies done, not taken by anyone else); in a shared project the claim is also placed on the remote. |
| **Isolation** | One worktree and one branch per task, with the files each task owns declared in the plan: parallel tasks never overlap. |
| **Model table** | For each harness and tier, the fallback order of the models in *your* plan. It is personal and lives outside the repository (`~/.config/harness-skills/models.md`). `agents-coord model` returns the model to use, skipping those whose quota is exhausted. |
| **Hand-off between engines** (`agents-relay`) | Near usage limits, work moves to another engine suited to the tier and with enough quota, and returns to the first one when its quota is restored. The daemon restarts by itself at login. |
| **Continuous monitoring** | The coordinating session is never left idle waiting: a monitor wakes it on every quota change, end of session, or ready task. |
| **Diagnostics** (`agents-coord doctor`) | Rules version, your harness's rows in the model table, exhausted quotas, missing tools, git identity and other active harnesses. |

## The loop

The diagram above is the cycle of every task, the same for all harnesses:

1. **Startup.** `doctor` checks rules and tools, `register` records the session, and
   `.agents/HANDOFF.md` and `.agents/PLAN.md` are read. Without these commands the project is not modified.
2. **Claim the task.** `next` (or `claim`) assigns a task and its worktree; its status becomes
   `in-progress` in the plan.
3. **Choose the model.** The task's tier (decided at planning time with a frontier model) and
   the model table give the model; if its quota is exhausted, the next one of the same tier is
   used. Every sub-agent starts with the model specified, never an inherited one.
4. **Execute.** The work is split into independent tasks, one per sub-agent, each in its own
   worktree and with its own files.
5. **Validate.** No task is finished without tests, linter, type checker and secret scanning
   (`gitleaks`); the real outcome, even when it fails, must be reported.
6. **Review.** Two-pass review: first a standard-tier reviewer; if it rejects, the rework gets the
   reviewer's notes and the next review is frontier. Security, authentication and secrets
   are always frontier.
7. **Integrate.** Merging into the main branch happens only inside `merge-lock`/`merge-unlock`,
   one at a time, with validation after each merge, then push. If the commit authors are not
   all the configured user, a pull request is opened instead of merging.
8. **Handoff.** Plan and handoff are updated, unfinished tasks are released and the session
   unregisters. The cycle restarts from step 1, with another agent if needed.

Two mechanisms run around the cycle: `agents-relay` moves work between engines based on
quota, and continuous monitoring makes sure the coordinating session is never idle
while there is ready work.

## What it is not

It is not a framework for writing agents nor a model gateway: it does not run LLMs, does not
manage API keys and does not replace the individual harnesses. It is rules, a coordination
registry and a relay, in bash and Python with no external dependencies, designed to work with the
tools you already have installed.

## Installation

```bash
git clone <repository-url> ~/progetti/harness-skills
cd ~/progetti/harness-skills
./install.sh              # add --with-rtk for the RTK hooks
```

`install.sh` writes the rules in a block delimited by
`<!-- harness-skills:begin -->` / `<!-- harness-skills:end -->` and leaves the rest of the files untouched.
Before modifying an existing file for the first time it makes a backup
(`*.harness-backup-<date>`).

| Harness                    | Global file                               |
|----------------------------|-------------------------------------------|
| Claude Code                | `~/.claude/CLAUDE.md`                     |
| Codex                      | `~/.codex/AGENTS.md`                      |
| Antigravity, Gemini CLI    | `~/.gemini/GEMINI.md`                     |
| GitHub Copilot CLI         | `~/.copilot/copilot-instructions.md`      |
| Git (OS and editor files)  | `~/.config/git/ignore`                    |

It also creates `~/.local/share/harness-skills` (a link to the repository),
`~/.local/bin/agents-coord` and `~/.local/bin/agents-relay`.

Copilot in VS Code has no verified global instructions file: inside projects it
reads `AGENTS.md` and `.github/copilot-instructions.md`.

Other commands: `./install.sh --check` (reports differences, exit 1 if there are any),
`./install.sh --uninstall` (removes blocks and links, keeps backups).

## Updating the rules

1. Edit `rules/AGENTS.md`, update `VERSION` and `CHANGELOG.md`.
2. `make check`, commit, push.
3. `./install.sh` on every machine (after `git pull`).

`agents-coord doctor --harness <id>` reports when the installed rules differ from the
repository, when more than 30 days have passed since the last review, and when the
harness's row in `rules/models.md` needs to be initialized or re-verified.

## agents-coord

```bash
id=$(agents-coord register claude-code --model claude-opus-5-5)
read -r task tier model < <(agents-coord next "$id")   # free task, tier and model
agents-coord heartbeat "$id"
agents-coord run antigravity --task T001 --from "$id" -- agy -p "…"   # launched engine: own session and heartbeat
agents-coord can-merge agent/claude-code/T001
agents-coord merge-lock "$id" && git merge … ; agents-coord merge-unlock "$id"
agents-coord release "$id" T001
agents-coord unregister "$id"
agents-coord status                # sessions, tasks, merge, main checkout
agents-coord init                  # plan, handoff, .gitignore and pre-commit hook

agents-coord model claude-code frontier          # model to use for the tier
agents-coord quota-exhausted claude-code claude-opus-5-5 --until "+5 hours"
agents-coord model claude-code standard --allow-downgrade
```

Exhausted-quota markers live in `~/.local/state/harness-skills/quota/` and apply to
all sessions of the same harness on the machine.

State lives in `$(git rev-parse --git-common-dir)/agents/`: shared by all
worktrees, never versioned. A session expires after 30 minutes without a heartbeat
(`AGENTS_TTL`) or when the PID registered with `--pid` no longer exists; its tasks
become available again.

Protection against unregistered harnesses: `merge-lock` refuses a main checkout
with changes outside `.agents/PLAN.md` and `.agents/HANDOFF.md`; `status` reports them,
along with `in-progress` tasks never claimed through `agents-coord`; the pre-commit hook installed
by `init` rejects commits on the main branch outside the merge lock. Manual commit
by the user: `AGENTS_COORD_ALLOW_MAIN=1 git commit …`.

## agents-relay

Passes the "ball" between Claude Code and Antigravity when one of them is close to its usage
limits, and wakes Claude when its quota is restored. Python 3 only (standard library).
It does not merge, does not push, does not touch worktrees.

Signals: Claude usage from `claude -p /usage` (main source, 5-minute cache, consumes no
tokens; the status line, if present and newer than 10 minutes, takes precedence),
limit errors in the Claude Code transcripts (`~/.claude/projects`, last 8 hours),
`agy usage --json` for Antigravity (5-minute cache), `claude-code` sessions of
`agents-coord` (alive if heartbeat < 15 min).

```bash
agents-relay enable                  # enable the relay for the current repository
agents-relay install-units           # user systemd timer: tick-all every 3 minutes
agents-relay status [--json]         # who holds the ball, and the signals
agents-relay tick --dry-run          # show what it would do, without changing anything
agents-relay brief T001 -            # write the task brief (what is left to do)
agents-relay yield claude-code       # cooperative hand-off to the other harness
agents-relay disable                 # disable; uninstall-units removes the timer
agents-relay strategy [--json]       # who does what with current quotas (applies nothing)
agents-relay ensure-daemon           # start the detached daemon if it is off
```

The daemon (`agents-relay daemon`) runs in the graphical session, starts at login (autostart
installed by `install.sh`) and, if it is off, the Claude Code hook and
`agents-coord doctor` restart it. It keeps the state of each engine (Claude Code, Antigravity,
Copilot) and sleeps at most until the first known quota restore. When an engine goes from
exhausted to available it restarts immediately (without the frequency waits) and computes the strategy:
each ready job goes to the engine suited to its tier (table in `rules/models.md`), best
in the ranking and with enough quota, or waits; `todo` tasks are reassigned and
the handoff receives a "Strategia al ripristino di …" (recovery strategy) section. Copilot is
opt-in: it takes only the `todo` tasks whose Harness column in the plan is `copilot`, never
unassigned ones (neither from the relay nor from `agents-coord next`). A live Claude session that is
stalled on the limit error does not block the wake-up. In the brief, `Bocciature: N` (N >= 2)
raises the task by one tier.

Per-project configuration in `$(git rev-parse --git-common-dir)/agents/relay/config`
(`key=value`): `claude_low_pct=85`, `claude_resume_pct=60`, `agy_low_remaining=0.15`,
`agy_group=Gemini Models`, `wake_claude=1`, `claude_bin=` (auto), `claude_usage_ttl=300`, `claude_model=opus`,
`stale_minutes=45`, `main_branch=` (auto). Log in `agents/relay/log`.

The hand-off to Antigravity changes the Harness column of `in-progress` tasks, appends to
`.agents/HANDOFF.md` the instructions and brief of each task, and commits only `PLAN.md` and
`HANDOFF.md` (`chore(relay): ...`) on the main branch. The return to Claude does the
reverse and refuses to commit if the main checkout has other changes. The
wake-up starts `claude -p` with `systemd-run --user`, at most once every 30 minutes, only
after a return, with no live sessions and with work available (tasks in progress, in
review, or ready `todo`).

Claude Code configuration (`~/.claude/settings.json`); the status line is optional
(the VS Code extension does not run it: usage comes from `/usage` via the CLI), and the hook delivers the hand-off request to Claude:

```json
{
  "statusLine": {
    "type": "command",
    "command": "agents-relay statusline",
    "refreshInterval": 60
  },
  "hooks": {
    "PostToolUse": [
      { "matcher": "*", "hooks": [{ "type": "command", "command": "agents-relay hook" }] }
    ]
  }
}
```

## Prerequisites

| Tool       | Use                                  | Installation (Ubuntu)                  |
|------------|--------------------------------------|----------------------------------------|
| git        | everything                           | `sudo apt install git`                 |
| gh         | publishing, GitHub identity          | `sudo apt install gh`                  |
| gitleaks   | secret scanning                      | official release in `~/.local/bin`     |
| rtk        | token reduction (OSS edition)        | `RTK_EDITION=oss`, official script     |
| shellcheck | script linting                       | `sudo apt install shellcheck`          |
| bats       | script testing                       | `sudo apt install bats`                |

## VS Code extension

`vscode/harness-relay/` contains a read-only extension that shows quotas, relay, sessions,
tasks and remote collaborators. Installation: `make vscode && make vscode-install`. Details in the
[extension README](vscode/harness-relay/README.md).

## Development

```bash
make check    # shellcheck, py_compile (and ruff if present), bats, gitleaks
```

## License

Apache License 2.0: see [LICENSE](LICENSE) and [NOTICE](NOTICE). It covers the rules, the command-line tools
and the VS Code extension.
