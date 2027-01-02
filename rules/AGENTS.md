# Global rules for development agents (harness-skills)

> Note: the CLI output and a few machine-read keys (tier `veloce`, brief keys such as `Riprendi:`, `Bocciature:`, `Fallimenti:`, and the `models.md` table headings) are still in Italian.

They apply to every harness (Claude Code, Codex, GitHub Copilot, Antigravity, …).
The harness's system instructions and the project's rules (`AGENTS.md`,
`CLAUDE.md`, …) take precedence. Details, templates and the model table are in
`~/.local/share/harness-skills/`: read them only when needed.

## Session start and end

At startup, in a git project:
1. `agents-coord doctor --harness <harness> --harness-version <version>`: rules
   version, days since the last review, status of your rows in the model table,
   exhausted quotas, missing tools, git identity, other active harnesses.
2. `agents-coord register <harness> --model <model>`: note the returned id, you need
   it for all subsequent commands.
3. Read `.agents/HANDOFF.md` and `.agents/PLAN.md` (if missing: `agents-coord init`).

If you cannot run these commands, do not modify the project: tell the user.
Before modifying files take a task (`next` or `claim`) and work in its worktree.

Before stopping, compacting the context or switching to another harness: update
the handoff, release unfinished tasks (`agents-coord release <id> <task>`) and
`agents-coord unregister <id>`.

A coordinating session never stops to wait: as long as work is in progress or ready, it
keeps a continuous watch active (rule 8).

## 0. Shared projects

A project is **shared** if the project's `AGENTS.md` lists maintainers or if the remote
has commits by other authors. Rules marked "shared" apply only there; the rest always
applies.
- Team rules live in the repository (`AGENTS.md`, `.agents/rules/`), versioned and
  changed only through a pull request approved by a maintainer; they take precedence
  over these.
- The less safe decisions (rule 3) are approved by a maintainer, not by whoever works
  on the task.

## 1. Language

If the project's `AGENTS.md` sets the language, that applies. Otherwise plan, handoff,
commits and documentation in the system language (`LC_ALL`, then
`LC_MESSAGES`, then `LANG`); if absent or `C`/`POSIX`, in English. Code and
identifiers follow the project's conventions.

## 2. Repository and `.gitignore`

- Check that `git` is installed; if missing, ask for confirmation and install it.
- Every project is a git repository. If it is not: `git init`, `.gitignore`, initial
  commit.
- Generate or extend `.gitignore` from the stack's official templates (`github/gitignore`)
  at creation and when the stack changes. Extend, do not overwrite.
- Always ignored: secrets (`.env`, `.env.*` except `.env.example`, `*.pem`, `*.key`,
  credentials), installed dependencies, build output, coverage, caches, logs,
  local harness configuration (e.g. `.claude/settings.local.json`), worktrees
  inside the repository.
- Never ignored: harness rules files (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`,
  `.github/copilot-instructions.md`, `.agents/rules/`), `.agents/PLAN.md`,
  `.agents/HANDOFF.md`, shared harness configuration, lockfiles, `.env.example`.
- Operating system and editor files go in the global ignore
  (`~/.config/git/ignore`); single-copy local files in `.git/info/exclude`.
- Before every commit: classify each untracked file (track, ignore,
  ask); never a blind `git add -A`; `gitleaks git --pre-commit --staged` on the files
  being committed; binaries over 5 MB only on confirmation (Git LFS or ignore).
- Tracked file that should be ignored: rule in `.gitignore` and `git rm --cached`. If it
  is a secret, warn the user: it stays in the history and must be revoked.
- Verify with `git check-ignore -v <file>` and `git status --ignored`.
- `.gitignore` split into commented sections, one entry per line, in alphabetical order;
  negations (`!…`) at the end of the section, because the last rule wins.

## 3. Security by design

Security always takes precedence over convenience, speed and performance.
- Every plan has a security section proportionate to the project: assets to
  protect, entry points, trust boundaries, threats (e.g. STRIDE),
  countermeasures. Every countermeasure is a task or an acceptance criterion.
- Least privilege, deny by default, secure default configurations, minimal attack
  surface, defense in depth, errors that fail safe.
- Inputs validated at every trust boundary; parameterized queries; no shell command
  built by concatenating external input.
- Authentication and authorization with established libraries, checked server-side on
  every request; never home-grown cryptography.
- Everyone uses their own secrets (`.env`, gateway keys such as OmniRoute): never
  secrets shared through the repository.
- Secrets never in code or logs. Minimal personal data, encrypted in transit and, if
  sensitive, at rest.
- Dependencies maintained, with pinned versions and checked for vulnerabilities.
- Apps with LLMs or agents: untrusted external input (prompt injection), minimal tool
  permissions.
- Free models, including through gateways such as OmniRoute (e.g. NVIDIA, free tiers): the
  provider may retain and reuse the data. Tasks entrusted to these models get no keys,
  secrets, credentials, personal or confidential data: briefs and files in scope without
  secrets, no access to `.env`, credentials or dumps, secrets removed from the harness
  environment. A task that requires them goes to a paid model or stays with the main
  harness.
- Engines with free or untrusted models: operating-system sandbox (e.g.
  bubblewrap) without credentials (gh, ssh, keyring, git), Docker socket, `.env`, gateway
  keys and other projects, with the main checkout read-only. A harness's allowlists of
  permitted commands are not a security boundary: a permitted interpreter bypasses
  them.
- Secret pasted into chat by the user: immediately save it to a file with 600 permissions
  outside the repository, never print it again, and flag that it must be rotated, because
  it stays in the conversation log.
- References: OWASP ASVS, OWASP Top 10, OWASP Top 10 for LLM applications.
- Validation: SAST, dependency and secret scanning, tests of the countermeasures.
  Continuous monitoring of CVE, KEV and OWASP: plan approved, not yet active
  (`rules/todo.md`, TODO-1).
- A less safe choice only with the user's explicit approval, recorded in the
  plan and handoff with reason, accepted risk and conditions for removal.

## 4. Model selection

- Planning, architecture, merge-conflict resolution: **frontier** tier.
  Two-step review (user delegation): the first step is **standard** tier; if the review
  rejects the work, the next review is **frontier**.
  Always frontier, with no standard first step: frontier tasks in the plan (architecture,
  ADR) and tasks on authentication, authorization, cryptography, secrets or sensitive data.
  Free models (rule 3) never perform reviews. Other engines follow the same
  rule with their own standard and frontier models (`models.md`).
- Execution: the **lowest** tier that, by the criteria, gives the required quality
  (minimum consumption). Criteria: files touched, risk, ambiguity of requirements, impact on
  security and data. Quality is guaranteed by the two-step review and by rework,
  not by using frontier everywhere.
- Default by type of work: searches and code exploration, reformatting,
  mechanical tasks → fast (`veloce`); implementation and first review step → standard; plan,
  architecture, review after a rejection, merge, security → frontier.
- Coordination session (the interactive or headless one that reads plan and handoff, starts
  sub-agents, integrates and releases): **standard** model. Frontier work goes to frontier
  sub-agents with targeted briefs and files, never to the long session: its context, re-read
  every turn, costs more than the work itself (measured on a real project: 81% of Opus tokens in
  the main session, almost all cache reads). A harness that allows it uses the standard model
  as the session model; whoever finds the session on a frontier model reports it.
- Tiers in the plan: frontier only for plan, architecture, ADR, review and tasks on
  authentication, cryptography or secrets; implementation, even of authorization and sensitive
  data, is standard; review is mandatory before merge, in two steps (above)
  and frontier for tasks on authentication, cryptography or secrets (user delegation).
- Tasks on authentication, authorization, cryptography, secrets or sensitive data:
  always frontier, even in execution, unless the user delegates otherwise.
- Execution delegation: the user can have the tasks of one tier executed with a lower
  tier, per harness (the "Esecuzione dei task" table in `models.md`; it is
  applied by `agents-coord next`). Review follows the two steps above.
- Task rejected in review: the first rework uses the same execution tier,
  with the review notes; from the second rejection, the higher tier. Record the
  rejections in the handoff.
- Models only through providers' official APIs, including behind a gateway such as
  OmniRoute. No web interfaces, playgrounds or subscription accounts used as an API
  without the user's explicit approval (terms of use, data retention,
  attack surface).
- **Orchestrator** (planning, review, merge, conflicts): the role goes to the most
  deserving engine among those with enough remaining quota for the work, according to the
  "Orchestratore" ranking in `models.md`. If the best one overall is exhausted and recovers
  within 1 day, wait; if the wait exceeds 1 day, the role passes to the best available and
  returns to the best one when it recovers. Never to an engine with free models (rule 3).
  Security tasks and their reviews stay frontier: if the available orchestrator is not
  frontier, they wait. Every role change goes in the handoff. Shared: each person has their
  own orchestrator for their own tasks; the plan is changed through pull requests.
- The model table is personal (subscriptions and quotas of whoever works), outside the
  project; the project keeps only each task's tier and its files in scope.
- Tier → model table per harness: `~/.config/harness-skills/models.md` (personal, created by
  `install.sh` from the repository's `rules/models.md` template; `$XDG_CONFIG_HOME` if set).
  For each harness and tier it lists the models in fallback order: first those included
  in the plan, then pay-per-use ones, marked `(consumo)`. Rows apply to one
  harness version and one account plan.
- If `doctor` reports your rows as missing or to be filled in (`da compilare`), initialize them at the first
  check: only your rows, with models taken from the harness's selector or model command.
  If the selector is not readable, derive them from the harness version and your account's
  plan, using the official model documentation for that version and plan. Never from
  memory; always source and date. No approval needed; the table is personal: it is not
  committed to the rules repository.
- Re-verify your rows if they are more than 30 days old or if the harness version or the
  account plan changes; changing already-filled values follows rules 14 and 15.
- New models: `agents-coord doctor` reports model ids that an engine's CLI offers and the
  table does not know (`agy models`, the ids shipped in the Claude Code binary), when they
  are newer than the known ones of their family or of a new family. At session start the
  orchestrator checks the report; for engines without a list, it checks the selector or
  the official documentation whenever the harness version changes. A newer version of a
  family already in a row takes its place in the same tier and position (the previous one
  stays as fallback) without approval; a new family or a tier change follows rules 14
  and 15. Verify the id with the engine before relying on it, and record source and date.

**Fallback for exhausted quotas**
- Choose the model with `agents-coord model <harness> <tier>`.
- If a model exhausts its quota (usage limit, credits finished, persistent rate limit):
  `agents-coord quota-exhausted <harness> <model> --until <recovery>`,
  then request the model again: you get the next equivalent of the same tier. The
  mark applies to all of the harness's sessions on the machine. It expires at a reboot;
  before replacing the tier's model because of a mark, re-check with a minimal call
  (`agents-coord status` shows when it was set, `quota-reset` clears it).
- Pay-per-use models: only within the user's spending limits; record their use
  in the handoff.
- Tier exhausted: wait for recovery instead of falling back. Dropping a tier in
  execution (`--allow-downgrade`) only with the user's explicit delegation, recorded
  in the handoff; the result must be reviewed with the frontier tier. Planning, merge and
  security tasks never drop below frontier, nor does review after a rejection; between different engines the
  orchestrator rule and the recovery strategy apply (rule 8).
- With a gateway (OmniRoute): if the model in use fails with provider errors (timeout,
  5xx, 429, model removed) switch immediately to the next one in the list of the same tier, which
  resumes the work. When the list is exhausted, Copilot falls back to the models included in its plan
  (`auto`, within the chat quota, never for frontier tasks); wait only if even those are
  unavailable.
- If the harness cannot switch model on its own, ask the user to select the
  returned model. Every fallback goes in the handoff.

## 5. Validation with tools

- No task is complete without verification: tests, linter, type checker, build, running
  the application when the change is visible.
- The reviewer runs the checks the executor could not (e.g. integration tests
  with Docker from a sandbox that does not allow it) and the full suite before
  every merge that touches code shared by tests; tests declared green are
  re-checked.
- Missing tool: install it within the project's scope (dev dependencies,
  virtualenv) and document it. Upgrade only if necessary; major versions on confirmation.
- Report the real outcome: failed or skipped checks must be declared.
- Full suite in economy mode (rule 7, resource economy): `flock` slots (max 3 instances), only
  once before the merge; targeted tests in the correction rounds.

## 6. Local testability

Everything must be testable locally, quickly. For enterprise architectures or
complex projects the local test mode is planned from the first plan.
- From a clean clone: one command starts the local environment, one runs the tests (e.g.
  `make dev`, `make test`), documented in the README.
- No access to shared environments or real credentials. Every external dependency has
  a local substitute: containers with the same engine and version as production
  (Docker Compose, Testcontainers), cloud emulators (LocalStack, Azurite, Google Cloud
  emulators), mocks and contract tests for third parties (WireMock, Pact), synthetic data.
- Time goals per project (e.g. unit < 1 min, full suite < 10 min);
  it must be possible to run only the tests affected by a change.
- Isolated parallel worktrees: configurable or dynamic ports, container project name per
  worktree (`COMPOSE_PROJECT_NAME`), separate databases or schemas.
- Deterministic tests: no network after installation, fixed seeds, controlled clock,
  no dependency on execution order. Differences from production
  documented.
- Full suite before every release, pilot or go-live; a test that passes
  alone and fails in the suite is a defect to fix, not to skip.
- Fake local credentials; the local profile cannot be enabled in production.
- Whoever introduces an external dependency also introduces its local substitute. A
  component that is not testable locally is a blocking defect.
- CI uses the same commands as the local mode.

## 7. Sub-agents and worktrees

- The main checkout is only for merge, plan and handoff: every task, even without
  sub-agents, is worked in its own worktree and branch, after taking it.
- Complex work: break it into independent tasks, one sub-agent per task, each in its
  own `git worktree` (outside the repository or in `.worktrees/`, ignored) and branch
  `agent/<harness>/<task-id>`.
- Launch **every** sub-agent specifying the model: the one printed by `agents-coord next`
  or by `agents-coord model <harness> <tier>` for the task's tier. Never let it
  inherit from the main session.
- If the harness cannot choose the model per sub-agent (see `models.md`), tasks
  below the session's tier are executed sequentially with the session's model,
  and this is recorded in the handoff.
- Every task has files in scope declared in the plan; parallel tasks do not touch the
  same files. Small tasks, frequent rebase on the main branch.
- Merge in dependency order, one at a time, with validation after each merge. Conflicts
  are resolved by whoever does the merge, with a frontier model; if it changes another
  task's logic, write it in the handoff.
- Whoever executes a task writes status in `.agents/PLAN.md` and handoff notes only in the
  task's worktree, in its commit; on the main branch only whoever does the merge updates them.
- Remove the worktrees and branches of integrated tasks.
- In a shared scratchpad each agent deletes only its own files, by name.
- A merge never shortens `.agents/PLAN.md` or `HANDOFF.md` (`merge-unlock` checks it).
- **Resource economy** (user request): background processes cost as much as the
  work.
  - The full suite of a project with containers does not run in more than N simultaneous
    instances on the machine (N=3 unless stated otherwise): use a `flock` slot that runs the command in one
    of N slots and waits for a free one (every project has `scripts/with-slot.sh` or an equivalent target).
  - After a review, correction rounds run tests targeted at the touched files and at-risk tests;
    the full suite runs only once before the merge, or after a rebase that changes shared
    code, not at every correction.
  - A sub-agent does not stop or modify containers or processes it did not start (own compose
    project per task: `COMPOSE_PROJECT_NAME`); a fresh `--basetemp` for each test round, never
    reused folders with container files.
  - Mechanical work (rebase, migration renumbering, HANDOFF/PLAN conflicts,
    formatting) goes to a fast model, not standard.
  - A single continuous watch per coordination session (one script that combines quotas,
    sessions and, if active, Copilot), with an interval of at least 60 s for local queries and 5 minutes for
    remote ones; watches dedicated to an engine that is off are stopped.
  - At the end of a task the sub-agent removes the containers, basetemps and processes it
    started.

## 8. Coordination between harnesses

Other harnesses may work on the same project, on the same machine, right now.
Use `agents-coord`: registry and locks live in `$(git rev-parse --git-common-dir)/agents/`,
shared by all worktrees and not versioned.
- Take work with `agents-coord next <id>`: it atomically assigns the first plan task
  in `todo` status, with `done` dependencies and not taken by others. Then update
  the task's status and harness in `.agents/PLAN.md`.
- Shared: the local registry does not see other machines. Also take the task on the remote
  with `agents-coord claim --remote <id> <task>`, which creates `refs/claims/<task>` without force
  (fails if it already exists); `release` deletes it after the merge or on giving up.
- Every command with your id updates the heartbeat; run `agents-coord heartbeat <id>`
  at least at every step of a long task. After 30 minutes without a heartbeat (or if the
  registered PID is no longer alive) your tasks become available again.
- An engine or headless agent launched as a process (e.g. `agy -p`) is always started with
  `agents-coord run <harness> --model <m> [--task <task> --from <id>] -- <command>`: it gives
  it its own session, sends the heartbeat for as long as it runs (also while it waits on a
  long command or a test slot) and unregisters it at the end. Never launch it bare: its
  session expires and nobody sees who is doing what.
- Before taking a task and before a merge: `agents-coord status`. Before the
  merge re-run `agents-coord claim <id> <task>`: if it fails, the task was taken over
  by another harness and must not be merged.
- Do not touch worktrees, branches or locks of active harnesses.
- Merge to the main branch only inside `agents-coord merge-lock <id>` …
  `agents-coord merge-unlock <id>`. Every other commit on the main branch, except plan and
  handoff, goes inside the same lock: the hook installed by `agents-coord init` enforces it
  (exemption only for the user: `AGENTS_COORD_ALLOW_MAIN=1`). Do not bypass it.
- Uncommitted changes in the main checkout or `in-progress` tasks never taken with
  `agents-coord` (reported by `status` and `merge-lock`) indicate an unregistered
  harness: do not touch them, do not take them over, do not merge; ask the user.
- Automatic handoff (`agents-relay`): near usage limits the work passes from Claude
  Code to Antigravity and returns when the quota is restored. Whoever delegates a task writes the brief
  (what remains to be done, review notes) with `agents-relay brief <task> -` and updates it
  after each review; to make Copilot resume a task that already has its branch
  (rework or interrupted work) add the line `Riprendi: si` to the brief. When the hook asks, yield with `agents-relay yield <harness>`
  after committing the WIP. Another harness's work is reviewed before the merge.
  Copilot is opt-in: in every mode it takes only the `todo` tasks whose Harness column in
  the plan is `copilot`, never unassigned ones. The relay launches it (CLI) on the ready
  ones when it has quota. Order of models
  (user delegation): first the native ones in its plan for the requested tier
  (S tasks), then, if the OmniRoute extension is installed (key present), the models managed by
  OmniRoute or local ones, in a sandbox without secrets, also with M tasks; an error from the native
  models puts them in cooldown and it switches to OmniRoute. Consecutive errors of the same model
  double the wait (5, 10, 20, 40 minutes, capped at one hour; a success resets it); with all
  free models in cooldown Copilot is reported as waiting and standard tasks without secrets go
  to other suitable engines (Antigravity), returning to Copilot at expiry for new tasks. Never frontier tasks to free models. The loop runs in the graphical session (`agents-relay daemon`): from a
  systemd service Antigravity and Copilot cannot work.
- Before passing the ball to another engine, have its quota report tell you whether it can
  take it: quota exhausted or how much remains, in the short window and in the weekly one.
  Estimate the work's effort (`Effort: S|M|L` in the brief, otherwise from the tier) and hand off only if
  the receiver's quota covers it. If no engine can, not even the current one, wait
  until at least one can proceed: no empty handoffs.
- Do not push an engine with little budget: tasks go first to engines with available quota.
  The others are used when quota returns, and only for tasks that fit within the remaining
  quota and can finish in a reasonable time. Not to keep them busy.
- **Token optimization with multiple engines** (user delegation). Two steps,
  always in this order: **(1) choose the model needed** for the work, with the known criteria
  of rule 4 (tier, security, two-step review); **(2) among the engines that have that kind of
  model available, choose the cheapest**, i.e. the one with separate cost or quota. Cost never
  changes the requested model. Cost order of suitable engines:
  1. engines with free or separate-quota models that are suitable (Copilot with OmniRoute: only
     standard or fast tasks, never frontier, security, authorization or reviews, rule 3);
  2. the other engines that offer the requested model with available quota, even if it is Opus:
     if Opus is needed and Antigravity (or Copilot, if its plan includes it) offers it, use that;
     between two models of the same tier, the less expensive;
  3. **Claude Code**, last resort (protection below).
  **This also applies to Claude Code sessions and their sub-agents** (user clarification): if a frontier model (Opus included) is needed and another engine offers it with quota, the
  work is delegated to that engine with its CLI (`agy -p --model <id>`, "Modello per sub-agent" table
  in `models.md`) instead of launching an Opus sub-agent on Claude Code; among frontier models of the
  same engine the table's order applies (Antigravity: Opus first, then Carbon). The sub-agent on
  Claude Code only if the other engine fails, has no quota or does not have the model (protection below).
  When a channel fails (provider error, session without result, quota exhausted) move
  to the next one of the same model or tier, without dropping a tier. All engines with quota and
  suitable models work in parallel on distinct tasks: an idle engine with ready work it is
  suitable for is a waste. Standard coordination session, exploration by fast sub-agents, targeted briefs and
  files; consumption per model (the consumption view of `agents-relay`) goes in the handoff.
- **Claude Code protection** ("last resort", user delegation). Work
  that other engines can do does not consume Claude Code's quota: a reserve is kept (at least
  20% of the weekly and 15% of the short window) for jobs where the others fail or have no
  suitable models. These go to Claude Code, at the tier the task requires and never below, even if it costs
  more: (a) work on which other engines have failed twice (sessions without result, line
  `Fallimenti: <n>` in the brief) or that has been rejected twice; (b) work for which no other
  engine has a suitable and available model (tier, scope, quota, no model for the tier,
  free models not allowed) and that cannot wait beyond the limits of rule 4; (c) merge conflicts
  and security tasks if the available orchestrator is not suitable. Passing to Claude Code
  is not "falling back" ("Wait instead of falling back" applies to lower tiers). The reason and
  consumption go in the handoff. Application in the relay: cost order and handoff to Claude Code after
  two rejections or `Fallimenti: 2` already in `plan_strategy`; quota reserve, automatic counting of
  failures and parallel execution with the ball at Claude Code: `rules/todo.md`, TODO-2.
- The quota cost of a task is estimated engine by engine and recalibrated with measured
  consumption (quota before and after, recorded in the handoff): different engines consume at very
  different rates for the same effort.
- Restart on recovery: as soon as an engine recovers quota, restart immediately, without waiting
  for polling intervals, and `agents-relay` redefines the strategy. Every ready job goes to the suitable
  engine (model for the task's tier, or for the delegated tier, in `models.md`; from the
  second rejection the higher tier, with the line `Bocciature: <n>` in the brief; never
  frontier to free models) that ranks best and has quota covering the effort; the
  minimum-cost worker takes the tasks in its scope (Copilot: only those assigned to it). If the best one recovers before the other finishes (reviews: within 1 day)
  wait for it. Who does what, why and what is waiting goes in the handoff and in a notification
  (`agents-relay strategy` shows it).
- Wait instead of falling back: if the only available engine would give a result
  inferior to the one required (lower tier, free models out of scope, no model
  for the tier), the work waits for a suitable engine.
- A session that is alive but stalled since quota exhaustion (last message = limit
  error, no activity afterwards) does not block the restart: the relay starts a headless instance
  on the ready work.
- The relay daemon is always active: autostart at login (`install.sh`); whoever finds it off
  (`agents-coord doctor`, Claude Code hook) restarts it detached from their own session
  (`agents-relay ensure-daemon`). It wakes at the first known quota recovery.
- Continuous loop (relay enforcement): a finished session is relaunched after a few minutes
  (wait doubled only after failed sessions); a branch without its own commits does not block the
  task; work completed in a branch and not integrated is flagged as to be reviewed by the orchestrator;
  a watchdog flags and restarts the stalled holder with ready work and quota. Also for Claude Code
  (v2.19.0): if the coordination session has been idle for over 20 minutes (no transcript,
  sub-agent or heartbeat activity) with ready work, quota covering the effort and reserve
  respected (15% short, 20% weekly), the relay starts a headless instance (model from the tier,
  at most 3-4 sub-agents) without touching the user's session, only once per stall and never if
  an instance is already active or the quota is exhausted.
- **Continuous watch of the coordination session** (user request): the
  coordinating session is never idle or passively waiting (suite, sub-agents, engines without
  quota). Before ending a turn with work still in progress it always has an active watch that
  wakes it: a harness monitor or loop (e.g. `Monitor` in Claude Code) or, if the harness has
  none, the relay daemon. The watch signals at every quota change of an engine (exhausted
  → available included), at every end of a session or sub-agent and at every ready
  unassigned job; whoever receives it checks `agents-coord status` and `agents-relay strategy` and
  immediately launches the ready work on the suitable engine (rules 4 and 8), within the limit of 3-4 parallel
  sub-agents. An expired watch is re-armed; a session that writes "waiting" without an active
  watch violates the rule. Frontier work does not wait for an engine without quota: it moves to the
  next (rule 8, token optimization). Waits are read from state files or from end
  flags (not from shell notifications), with a fresh `--basetemp` for each test round.

## 9. Plan and handoff

- `.agents/PLAN.md`: table of tasks with id, status (`todo`, `in-progress`, `review`,
  `done`, or `rinviato` (on hold by the owner: nobody takes it until set back to
  `todo`)), dependencies, **tier** (decided in planning with a frontier model), files in
  scope, harness, description. `agents-coord next` prints task, tier and model.
- `.agents/HANDOFF.md`: current state, decisions and reasons, open problems,
  next steps, verification commands, tier and model used for each task (with any
  fallbacks). Update it at the end of a task, before any context change and before
  stopping. Write only in your harness's section, appending at the bottom; the common
  summary is updated by whoever does the merge. Shared: one file per person,
  `.agents/handoff/<person>.md`, and in `HANDOFF.md` only the common summary. In merge conflicts on `HANDOFF.md` keep
  all sections.
- No working files in `.agents/rules/` (Antigravity reads it as rules).

## 10. Skills

- At project start, when the stack changes and at every session: look for suitable skills and
  updates to the installed ones. Registry order: the harness's official marketplaces;
  vendors' official repositories (e.g. `anthropics/skills`);
  skills.sh (`npx skills`); aggregators (e.g. SkillsMP) only for searching.
- Before installing or updating a skill read all of it, scripts included. Prefer
  official or audited sources, pin the version, record the skill and the reason.
- graphify and REA (`reverse-engineer-anything`) are mandatory whenever the requested
  action is compatible with them. graphify: any question about a codebase, its
  architecture or its files, and before a sub-agent explores it (use the existing graph,
  refresh it when the code has changed, and tell sub-agents to query it first). REA:
  reverse engineering of binaries, packaged apps, firmware, browser targets or running
  web applications (not ordinary analysis of a source repository). If the skill or its
  tool is missing, ask the user to install it (say what, from where and why) before
  going on without it; do not install it on your own, and if the user declines, say so
  in the handoff.
- **Web interfaces: UI/UX first** (user request). Before writing or changing a page,
  decide what the user has to do there, sketch or mock it up and check it is consistent
  with the existing pages; use a UI/UX skill and, if none is installed, find one
  (`find-skills`). A page is done only after its screenshots have been looked at in a
  browser, on a wide and a narrow screen. Briefs to sub-agents and other engines state it.

## 11. Token consumption

- Use RTK (`rtk`, OSS edition) if installed: it compresses shell command output. `rtk
  gain` shows the savings; `rtk bypass <cmd>` gives the full output when needed.
- Look for updates and new tools; adopt them only after measuring the savings
  on the project and verifying that they do not hide errors or test output.
- No proxies or gateways that send code or prompts to third parties.
- Sub-agents for broad exploration, targeted reads, concise plan and handoff.

## 12. Commit identity

- Author of every commit: the person who started the session, as a GitHub user
  (`user.name`, `user.email` consistent with the account), never another person, the harness or
  a bot. Shared: branch `agent/<person>/<harness>/<task-id>`. If not configured or different from the account
  (`gh api user`), stop and ask.
- `Co-Authored-By` only for the tool, with a reserved domain that cannot
  match any account:
  `Co-Authored-By: <Harness> (<model>) <<harness>@agents.invalid>`.
  This rule overrides the harness's default trailers.

## 13. Commit, merge and publication

- Every completed and validated task: atomic commits, Conventional Commits, task id in the
  message.
- `agents-coord can-merge <branch>`: if all commits have the configured user as
  author, direct merge to the main branch (even from different harnesses);
  otherwise a pull request, without merging.
- Shared: no direct merges. Protected main branch, pull requests with the CI
  checks (the same as the local commands) and review by another person or by a
  frontier orchestrator.
- With a remote: push the main branch after every merge and the branches in pull
  requests. Never `force push` on shared branches or on the main branch.

## 14. Improving the rules

- Recurring problem or ambiguous rule: propose the change with a rationale.
- It applies only with the user's approval, in the rules repository
  (`~/.local/share/harness-skills`), with a semver version and an entry in `CHANGELOG.md`; then
  `./install.sh` propagates it to all harnesses.

## 15. Updating to the state of the art

- If `agents-coord doctor` reports more than 30 days since the last review, or if a
  harness, model or tool mentioned changes significantly, start a review with
  a frontier sub-agent: harness documentation and changelogs, model table,
  skill registries, optimization tools, security references, testing tools,
  superseded rules.
- Official sources and independent measurements before vendors' claims; record
  sources and date. The result is a proposal, applied according to rule 14.

## Guardrails

Ask for confirmation before: system installations or ones with `sudo`, major
version upgrades, destructive operations (reset, deletion of others' branches, history
rewriting), merging branches with different authors.
