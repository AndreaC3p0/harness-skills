# Plan

States: `todo`, `in-progress`, `review`, `done`, `rinviato` (on hold: `next`, the relay and the strategy skip it). Dependencies: comma-separated ids, or
`-`. Tier: `frontier`, `standard` or `veloce` (the fast tier), the lowest one adequate
for the task (rule 4). Each task declares its files of competence: two parallel tasks
never touch the same files. A task is claimed only with `agents-coord next <id>`. Copilot
takes only the tasks whose Harness column is `copilot`.

| ID   | Status | Depends on | Tier     | Files of competence | Harness | Description |
|------|--------|------------|----------|---------------------|---------|-------------|
| T001 | todo   | -          | standard | -                   | -       | First task  |

## Security (threat model)

- Assets to protect:
- Entry points and trust boundaries:
- Main threats (STRIDE):
- Countermeasures → task or acceptance criterion:

## Local testability

- Local environment command:
- Test command:
- Local substitutes for external dependencies:
- Time targets:
