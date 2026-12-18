# Approved plans, still to implement (TODO)

Work decided by the user but not yet active: **these are not rules in force**. An agent does
not apply them on its own initiative; it proposes them when the context makes them useful and
implements them only on request, following rules 14 and 15 for the parts that become rules.

## TODO-1 · Vulnerability monitoring: CVE, KEV, OWASP

Approved as a plan by the user.

**Why.** Rule 3 asks for dependency and secret scanning, but in practice it only runs in CI or
by hand: there is no continuous monitoring, actively exploited vulnerabilities get no priority,
and container images are left out. No verified public skill covers the need (skills.sh search
of 2026-12-11: KEV skills with fewer than 200 installs and unverified authors; for OWASP only
checklists, the most credible being `microsoft/hve-core@owasp-top-10`).

**What.**

1. Periodic check in the project (for a local service: a daily systemd timer):
   - dependency CVEs, using the stack's own tool (e.g. `pip-audit`, `npm audit`,
     `osv-scanner`) on the lockfiles;
   - container image CVEs with Trivy or Grype, version pinned;
   - cross-reference with the CISA KEV catalog (public JSON feed) and FIRST's EPSS scores:
     a CVE listed in KEV is "actively exploited".
2. Alerts only for new findings, deduplicated: urgent for KEV; normal for severe CVEs with a
   fix available; everything else in the periodic summary. Each alert states the package, the
   fixed version and where to act.
3. OWASP (Top 10, Top 10 for LLM applications, ASVS as reference): not a feed but a checklist
   of controls. A versioned table in the project: item → countermeasure → test that verifies
   it; periodic review with a frontier model; SAST security rules (e.g. Semgrep) in CI, with
   the same rules locally.
4. Testability (rule 6): fake KEV and EPSS feeds in tests, no network; the network is needed
   only by the real check.
5. Reusable part across projects: a skill in this repository (OWASP review procedure,
   CVE/KEV/EPSS cross-referencing, alert format) and a pointer in rule 3.

**Constraints.** Frontier tier (security). Official sources (NVD/OSV, CISA, FIRST, OWASP),
noted with the date. No project data sent to external services beyond the public CVE
identifiers.

## TODO-2 · Automatic enforcement of token optimization (rule 8)

Decided by the user; the rule is in force, but these parts of its enforcement in the relay are
not.

1. **Claude Code quota reserve**: `agents-relay` does not assign routine work to Claude Code if
   that would take its quota below the reserve (20% weekly, 15% short window; configurable);
   below the reserve only cases (a), (b), (c) of the protection apply.
2. **Automatic failure counting**: today the `Fallimenti: <n>` line of the brief is written by
   hand (rejections already count); the relay must increment it when another engine's session
   ends without a commit on the task.
3. **Parallel execution**: the relay launches Antigravity and Copilot tasks even when the ball
   is at Claude Code (today Antigravity works only with the ball: achieved with `agents-relay
   yield claude-code`).
4. **Opus via paid Copilot**: today Copilot is free-only (OmniRoute) and takes no frontier
   work; if the plan will include Opus, add the row in `rules/models.md`.
