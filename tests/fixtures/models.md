# Tier → modello per harness

The rules speak only of tiers. This table translates them into each harness's models.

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
| claude-code | 2.1.336   | da verificare (`/status`) | frontier | `claude-opus-5-5`            | elenco modelli di sistema dell'harness  | 2026-12-03 |
| claude-code | 2.1.336   | da verificare (`/status`) | standard | `claude-sonnet-5-5`          | elenco modelli di sistema dell'harness  | 2026-12-03 |
| claude-code | 2.1.336   | da verificare (`/status`) | veloce   | `claude-haiku-5-5`           | elenco modelli di sistema dell'harness  | 2026-12-03 |
| codex       | –         | –                         | frontier | da compilare                 | –                                       | –          |
| codex       | –         | –                         | standard | da compilare                 | –                                       | –          |
| codex       | –         | –                         | veloce   | da compilare                 | –                                       | –          |
| copilot     | 1.0.123   | GitHub Copilot Free       | frontier | non disponibile (piano Free: nessuna richiesta premium) | `copilot --help` 1.0.123, `gh api /copilot_internal/user` | 2026-12-09 |
| copilot     | 1.0.123   | GitHub Copilot Free       | standard | `auto` (scelta di Copilot nel piano Free) | `copilot --help` 1.0.123, `gh api /copilot_internal/user` | 2026-12-09 |
| copilot     | 1.0.123   | GitHub Copilot Free       | veloce   | `auto` (scelta di Copilot nel piano Free) | `copilot --help` 1.0.123, `gh api /copilot_internal/user` | 2026-12-09 |
| copilot     | 1.0.123   | OmniRoute (NVIDIA, gratuito) | standard | `nvidia/moonshotai/kimi-k3.1-pro`, poi `nvidia/nvidia/nemotron-3-ultra-550b-a55b`, `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`, `nvidia/poolside/laguna-xs-2.1` (task S e M non frontier, senza dati sensibili: regola 3); esaurita la lista o con il gateway irraggiungibile, ripiego sulla riga GitHub Copilot Free (`auto`) entro la quota chat | `GET /v1/models` di OmniRoute e prova di chiamata di strumenti, `copilot help environment` (BYOK); Kimi K3.1 Pro provato il 2026-12-11: chiamata di strumenti corretta, circa 20 s | 2026-12-11 |
| copilot     | 1.0.123   | OmniRoute (NVIDIA, gratuito) | veloce   | `nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b`, poi `nvidia/poolside/laguna-xs-2.1` | come sopra | 2026-12-09 |
| antigravity | 1.5.26    | Google AI Pro (`agy usage`) | frontier | `claude-opus-5-5-medium`, `gemini-4-carbon-high` (ordine: prima Opus, poi Carbon; «medium» approvato il 2026-12-13, «high» ha esaurito la settimanale del gruppo Claude in circa 20 minuti) | `agy models` 1.5.29 | 2026-12-13 |
| antigravity | 1.5.29    | Google AI Pro (`agy usage`) | standard | `gemini-4-neon-medium`, `claude-sonnet-5-5-medium`  (approvato dall'utente: la quota si consuma in proporzione al costo dei token, «high» esauriva la settimanale) | `agy models` 1.5.29 | 2026-12-11 |
| antigravity | 1.5.26    | Google AI Pro (`agy usage`) | veloce   | `gemini-4-hydrogen-medium`, `claude-sonnet-5-5-low` | `agy models` 1.5.26; tier dal blog Antigravity (Gemini 4 Neon) | 2026-12-08 |

## Orchestratore

Merit ranking for the orchestrator role (rule 4): planning, review,
merge and conflicts. The first with enough remaining quota wins; if the first is exhausted and
recovers within 1 day, wait. Engines with only free models are excluded (rule 3).
Merit is revisited with reviews: rejections and reviewer corrections recorded
in the handoff.

| Posizione | Harness | Modello | Motivo | Data |
|-----------|---------|---------|--------|------|
| 2 | antigravity | `gemini-4-carbon-high` | frontier; T033, T042, T043, T044 approvati senza bocciature | 2026-12-09 |
| – | copilot | OmniRoute (modelli gratuiti) | escluso: modelli gratuiti; piano Free senza frontier | 2026-12-09 |

## Modelli valutati e non utilizzabili

Tests with synthetic prompts through OmniRoute (tool calling, then a real task with
Copilot CLI in a sandbox). To be repeated if the OmniRoute configuration changes.

| Modello | Canale OmniRoute | Esito | Data |
|---------|------------------|-------|------|
| DeepSeek V4 Pro/Flash, Kimi K2.6/K2.7, GLM 5.2, GPT-OSS 120B/20B | `cfp/…` (Cloudflare Playground, via browser automatizzato) | 503: richiede Playwright e Chromium nel container di OmniRoute | 2026-12-09 |
| DeepSeek V4, Kimi K2.7, GLM 5.3 | `dva/…` (bridge di un account Devin CLI, a consumo) | 503: bridge non configurato | 2026-12-09 |
| GPT-OSS 120B | `ddgw/tinfoil/gpt-oss-120b` (chat web di DuckDuckGo) | chiamata singola ok; in Copilot errori transitori e chiamate di strumenti restituite come testo: inutilizzabile per gli agenti | 2026-12-09 |
| Kimi, DeepSeek, GLM, GPT-OSS | `nvidia/…` (API ufficiale) | 410 `model_shutdown` (anche `gpt-oss-20b`) | 2026-12-09 |
| `auto/kimi`, `auto/glm`, `auto/deepseek` | combinazioni di OmniRoute | falliscono sui canali sopra | 2026-12-09 |
| Kimi K3.1 (senza `-pro`), Kimi K3 | `nvidia/moonshotai/…` (API ufficiale) | 404 per K3.1, 410 `model_shutdown` per K3; `kimi-k3.1-pro` invece funziona (tabella sopra). Senza il prefisso `nvidia/` OmniRoute non trova il modello | 2026-12-11 |
| Kimi K3 (max, high, low) | `dva/…` (bridge di un account Devin CLI) | 503: bridge non configurato | 2026-12-11 |

`cfp`, `dva` and `ddgw` are unofficial channels (web interfaces or subscription accounts): besides
not working, they raise terms-of-use and data-retention problems. Do not enable them
without the user's explicit decision.

## Misure per il cambio di tier

A model changes tier only on measurements: independent sources plus the outcome of frontier
reviews on the project's tasks. Whoever reviews the work of a model on trial adds a row
to its table. Promotion does not affect rule 3: a free model stays excluded from
security, secrets, personal data and the orchestrator role even if promoted.

Criteria for promotion to frontier (execution): at least 8 M tasks reviewed, at least 80%
approved at first review with at most minor corrections, no security
regressions, and independent measurements comparable with the table's frontier models.
Demotion: two consecutive rejections on tasks of the same tier.

### Kimi K3.1 Pro (`nvidia/moonshotai/kimi-k3.1-pro`), tier standard, in prova da 2026-12-11

First Copilot model with OmniRoute since 2026-12-11, after the 429s of Nemotron 3 Ultra. No
task reviewed yet: rows are added with the reviews.

| Data | Progetto | Task | Effort | Esito della revisione | Correzioni del revisore | Note |
|------|----------|------|--------|-----------------------|-------------------------|------|

### Nemotron 3 Ultra (`nvidia/nvidia/nemotron-3-ultra-550b-a55b`), tier standard, in prova da 2026-12-09

Public measurements (2026-12-09): SWE-bench Verified about 69% and Terminal-Bench 2.1 about 51%
in Vals AI's independent measurement (reported by BenchLM); NVIDIA claims 65–74% and
54–56% depending on the harness. On the same Vals AI SWE-bench Verified (September 2026
snapshot) the frontier models are around 95–97%. Sources:
https://www.vals.ai/benchmarks/swebench, https://benchlm.ai/models/nemotron-3-ultra,
https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4.
Provisional outcome: stays standard; measurements on the project decide.

| Data | Progetto | Task | Effort | Esito della revisione | Correzioni del revisore | Note |
|------|----------|------|--------|-----------------------|-------------------------|------|

## Esecuzione dei task

Delegation decided **by the user** for a harness: tasks of the indicated tier are executed with a
lower tier. Planning, architecture and merge stay frontier; review follows the two steps (rule 4). Without a
row, every task is executed with its own tier. `agents-coord next` takes it into account.

| id          | Tier del task | Tier di esecuzione | Decisione                                                      | Data       |
|-------------|---------------|--------------------|----------------------------------------------------------------|------------|
| claude-code | frontier      | standard           | utente: sviluppo su Sonnet, Opus per progettazione e revisione | 2026-12-04 |
| antigravity | frontier      | standard           | utente: delega generale estesa ad Antigravity (sviluppo su modello standard, revisione frontier; esclusi sicurezza/segreti) | 2026-12-13 |

## Modello per sub-agent

If the harness cannot choose the model of each sub-agent, tasks below the session's
tier are executed sequentially with the session's model (rule 7). Each harness
fills in its own row together with the model rows.

| id          | Modello per sub-agent | Come                                                        | Verificato |
|-------------|-----------------------|-------------------------------------------------------------|------------|
| claude-code | sì                    | parametro `model` dello strumento Agent (`haiku`, `sonnet`, `opus`); senza, eredita dalla sessione | 2026-12-03 |
| codex       | da compilare          | –                                                           | –          |
| copilot     | sì (CLI)              | `copilot -p --model <id>` lanciato come processo separato (anche da `agents-relay`: task S; con OmniRoute anche M) | 2026-12-09 |
| antigravity | sì (CLI)              | `agy -p --model <id>` lanciato come processo separato (anche da `agents-relay`) | 2026-12-08 |

To be clarified at the next review: placement of Fable 5.2
(`claude-fable-5-2`) relative to Opus 5.5 in the frontier tier, and the Claude
account plan (included or pay-per-use models).
