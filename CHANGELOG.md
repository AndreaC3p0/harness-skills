# Changelog

Semver: major when a mandatory behaviour changes, minor when a rule is added, patch for fixes.

## 2.27.0 - 2027-01-02

- Quota marks expire at a reboot, `status` and `doctor` say when they were set, and the relay removes an Antigravity mark contradicted by `agy usage` (e.g. after a login).
- `agents-coord run --task` rejects a model of a different tier from the task's (override: `--allow-tier`).
- Antigravity without login is reported as such (`doctor`, strategy, plugin) with the command to run, instead of just «unknown».
- Copilot: its prompt forbids the `rtk` prefix (Copilot CLI 1.0.129 matches `rtk agents-coord` as `rtk`, which no allow entry covers); a session stopped by a denied command with no changes is not relaunched (`agents-relay restart <task>`), and `doctor` reports it.
- New plan status `rinviato`: tasks on hold that `next`, the relay and the strategy skip.
- New rules: own files only in a shared scratchpad; `merge-unlock` refuses a merge that loses PLAN.md tasks or shrinks HANDOFF.md (`--allow-shrink`).
- Plugin 0.8.0: «Now» view of who is doing what, including Claude Code sub-agents, test runs and stalled assignments.

## 2.26.0 - 2026-12-31

- New `agents-coord run`: launches an engine with its own session, heartbeat while it runs and,
  with `--task`/`--from`, takes the task and gives it back at the end.
- New rule 8 item: an engine launched as a process is always started with it (sessions of
  `agy -p` processes waiting on a test slot were expiring and their tasks disappeared).

## 2.25.0 - 2026-12-29

- New rule 10: web interfaces are designed UI/UX first, with a dedicated skill (found with `find-skills` if missing); a page is done only after its screenshots have been checked. Requested and approved by the user.

## 2.24.0 - 2026-12-26

- **Behaviour change** (rule 8): Copilot is opt-in. It takes only the `todo` tasks whose Harness column in the plan is `copilot`, never unassigned ones, in every mode (`agents-relay` tick, strategy and `start`, `agents-coord next`). Before, it could get security or authorization tasks, which the plan marks as standard.
- To let Copilot work on a task, write `copilot` in its Harness column. Check rows already marked `copilot`: earlier recovery strategies may have written it.

## 2.23.0 - 2026-12-23

- New rule 4 check for new models: `agents-coord doctor` reports model ids offered by the Antigravity and Claude Code CLIs that the models table does not know.
- New rule 10: graphify and REA must be used whenever the action is compatible; if missing, ask the user to install them.

## 2.22.1 - 2026-12-18

- Documentation, templates, installer messages and plugin UI translated to English. Machine-read keys (brief keys, models table headers, tier `veloce`) and the output of `agents-coord`/`agents-relay` remain Italian for now.

## 2.22.0 - 2026-12-18

- First public release. (The rule texts are currently written in Italian.)
