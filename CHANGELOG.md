# Changelog

Semver: major when a mandatory behaviour changes, minor when a rule is added, patch for fixes.

## 2.23.0 - 2026-12-23

- New rule 4 check for new models: `agents-coord doctor` reports model ids offered by the Antigravity and Claude Code CLIs that the models table does not know.
- New rule 10: graphify and REA must be used whenever the action is compatible; if missing, ask the user to install them.

## 2.22.1 - 2026-12-18

- Documentation, templates, installer messages and plugin UI translated to English. Machine-read keys (brief keys, models table headers, tier `veloce`) and the output of `agents-coord`/`agents-relay` remain Italian for now.

## 2.22.0 - 2026-12-18

- First public release. (The rule texts are currently written in Italian.)
