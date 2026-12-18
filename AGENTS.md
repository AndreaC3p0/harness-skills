# Project rules: harness-skills

This repository contains the global rules for development agents. The installed global
rules apply; in addition:

- Requirements: `01-req.md`. Canonical rules: `rules/AGENTS.md`. Every new or
  changed rule must stay consistent with both.
- The rules are loaded in every session of every harness: keep them short and imperative,
  details go in files read only when needed.
- A change to the rules requires the user's approval, a version in `VERSION` and an
  entry in `CHANGELOG.md` (rule 14).
- Before every commit: `make check` (shellcheck, bats, gitleaks).
- After a merge that changes rules or scripts: `./install.sh` to propagate them to the machine.
