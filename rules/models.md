# Tier → modello per harness

The rules speak only of tiers. This table translates them into each harness's models.

**This is the repository's generic template.** The real table is personal (subscriptions, plans and
quotas of whoever works) and lives outside the repository, in `~/.config/harness-skills/models.md`
(`$XDG_CONFIG_HOME/harness-skills/models.md`): `install.sh` creates it from this template if missing, and
`agents-coord` and `agents-relay` read that one, then this file. Personal values are not committed.

| Tier      | Uso                                                        |
|-----------|------------------------------------------------------------|
| frontier  | planning, architecture, review after a rejection, merge, security |
| standard  | implementation of medium-complexity tasks, first review step |
| veloce    | mechanical tasks, code searches, reformatting (fast tier)  |

## Come si legge

- One row per harness and tier. `Modelli` (models) is the **fallback order**: the first
  available one is used; if its quota is exhausted, move to the next, equivalent one in the same
  tier. The same applies to a provider error (timeout, 5xx, 429, model removed) with a
  gateway such as OmniRoute: `agents-relay` moves to the next one and puts the one that
  failed into cooldown (30 minutes; 24 hours if removed).
- First the models included in the plan, then pay-per-use ones, marked `(consumo)`.
- The available models depend on the **harness version** and on the **account**
  (plan): that is why they are in the row, and when they change the row must be re-verified.
- `agents-coord model <id> <tier>` returns the model to use, skipping those with an
  exhausted quota.

## Chi compila la tabella

- Each harness fills in **only its own rows** (one per tier), the first time
  `agents-coord doctor --harness <id>` reports them as to be initialized (rule 4).
- Source, in order of preference:
  1. the harness's model selector or model-listing command;
  2. if the selector is not readable: the official documentation of the models
     available for **that version** of the harness and **that plan** of the account.
  Never the model's memory alone. Write the source in `Fonte` and the date in `Verificato`.
- Missing rows or rows with `da compilare` (to be filled in) are filled in without approval. Changing
  already-filled values is a revision (rules 14 and 15). Rows verified more than 30 days ago,
  or with a version or plan different from the current ones, must be re-verified.
- `id` is the name used in `agents-coord register <id>`.

| id          | Versione  | Account (piano)           | Tier     | Modelli (ordine di fallback) | Fonte                                   | Verificato |
|-------------|-----------|---------------------------|----------|------------------------------|-----------------------------------------|------------|
| claude-code | –         | –                         | frontier | da compilare                 | –                                       | –          |
| claude-code | –         | –                         | standard | da compilare                 | –                                       | –          |
| claude-code | –         | –                         | veloce   | da compilare                 | –                                       | –          |
| codex       | –         | –                         | frontier | da compilare                 | –                                       | –          |
| codex       | –         | –                         | standard | da compilare                 | –                                       | –          |
| codex       | –         | –                         | veloce   | da compilare                 | –                                       | –          |
| copilot     | –         | –                         | frontier | da compilare                 | –                                       | –          |
| copilot     | –         | –                         | standard | da compilare                 | –                                       | –          |
| copilot     | –         | –                         | veloce   | da compilare                 | –                                       | –          |
| antigravity | –         | –                         | frontier | da compilare                 | –                                       | –          |
| antigravity | –         | –                         | standard | da compilare                 | –                                       | –          |
| antigravity | –         | –                         | veloce   | da compilare                 | –                                       | –          |

## Orchestratore

Merit ranking for the orchestrator role (rule 4): planning, review,
merge and conflicts. The first with enough remaining quota wins; if the first is exhausted and
recovers within 1 day, wait. Engines with only free models are excluded (rule 3).
Merit is revisited with reviews: rejections and reviewer corrections recorded
in the handoff.

| Posizione | Harness | Modello | Motivo | Data |
|-----------|---------|---------|--------|------|

## Misure per il cambio di tier

A model changes tier only on measurements: independent sources plus the outcome of frontier
reviews on the project's tasks. Whoever reviews the work of a model on trial adds a row
to its table (date, project, task, effort, review outcome, reviewer corrections,
notes). Promotion does not affect rule 3: a free model stays excluded from
security, secrets, personal data and the orchestrator role even if promoted.

Criteria for promotion to frontier (execution): at least 8 M tasks reviewed, at least 80%
approved at first review with at most minor corrections, no security
regressions, and independent measurements comparable with the table's frontier models.
Demotion: two consecutive rejections on tasks of the same tier.

## Esecuzione dei task

Delegation decided **by the user** for a harness: tasks of the indicated tier are executed with a
lower tier. Planning, architecture and merge stay frontier; review follows the two steps (rule 4). Without a
row, every task is executed with its own tier. `agents-coord next` takes it into account.

| id          | Tier del task | Tier di esecuzione | Decisione                                                      | Data       |
|-------------|---------------|--------------------|----------------------------------------------------------------|------------|

## Modello per sub-agent

If the harness cannot choose the model of each sub-agent, tasks below the session's
tier are executed sequentially with the session's model (rule 7). Each harness
fills in its own row together with the model rows.

| id          | Modello per sub-agent | Come                                                        | Verificato |
|-------------|-----------------------|-------------------------------------------------------------|------------|
| claude-code | sì                    | parametro `model` dello strumento Agent (`haiku`, `sonnet`, `opus`); senza, eredita dalla sessione | 2026-12-03 |
| codex       | da compilare          | –                                                           | –          |
| copilot     | sì (CLI)              | `copilot -p --model <id>` lanciato come processo separato (anche da `agents-relay`) | 2026-12-09 |
| antigravity | sì (CLI)              | `agy -p --model <id>` lanciato come processo separato (anche da `agents-relay`) | 2026-12-08 |
