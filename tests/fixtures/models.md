# Tier → modello per harness

Le regole parlano solo di tier. Questa tabella li traduce nei modelli di ogni harness.

| Tier      | Uso                                                        |
|-----------|------------------------------------------------------------|
| frontier  | pianificazione, architettura, revisione dopo bocciatura, merge, sicurezza |
| standard  | implementazione di task di media complessità, primo passo di revisione |
| veloce    | task meccanici, ricerche nel codice, riformattazioni       |

## Come si legge

- Una riga per harness e tier. `Modelli` è l'**ordine di fallback**: si usa il primo
  disponibile; se ha esaurito la quota si passa al successivo, equivalente nello stesso
  tier. Anche per un errore del fornitore (timeout, 5xx, 429, modello rimosso) con un
  gateway come OmniRoute: `agents-relay` passa al successivo e rimette in raffreddamento
  quello che ha fallito (30 minuti; 24 ore se rimosso).
- Prima i modelli inclusi nel piano, poi quelli a consumo, marcati `(consumo)`.
- I modelli disponibili dipendono dalla **versione dell'harness** e dall'**account**
  (piano): per questo sono nella riga, e quando cambiano la riga va riverificata.
- `agents-coord model <id> <tier>` restituisce il modello da usare, saltando quelli con
  quota esaurita.

## Chi compila la tabella

- Ogni harness compila **solo le proprie righe** (una per tier), la prima volta che
  `agents-coord doctor --harness <id>` le segnala come da inizializzare (regola 4).
- Fonte, in ordine di preferenza:
  1. il selettore o il comando di elenco dei modelli dell'harness;
  2. se il selettore non è leggibile: la documentazione ufficiale dei modelli
     disponibili per **quella versione** dell'harness e **quel piano** di account.
  Mai la sola memoria del modello. Scrivi la fonte in `Fonte` e la data in `Verificato`.
- Righe mancanti o con `da compilare` si compilano senza approvazione. Cambiare valori
  già compilati è una revisione (regole 14 e 15). Righe verificate da più di 30 giorni,
  o con versione o piano diversi da quelli attuali, vanno riverificate.
- `id` è il nome usato in `agents-coord register <id>`.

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

Graduatoria di merito per il ruolo di orchestratore (regola 4): pianificazione, revisione,
merge e conflitti. Vince il primo con quota residua sufficiente; se il primo è esaurito e si
ripristina entro 1 giorno si attende. Esclusi gli engine con soli modelli gratuiti (regola 3).
Il merito si rivede con le revisioni: bocciature e correzioni del revisore annotate
nell'handoff.

| Posizione | Harness | Modello | Motivo | Data |
|-----------|---------|---------|--------|------|
| 2 | antigravity | `gemini-4-carbon-high` | frontier; T033, T042, T043, T044 approvati senza bocciature | 2026-12-09 |
| – | copilot | OmniRoute (modelli gratuiti) | escluso: modelli gratuiti; piano Free senza frontier | 2026-12-09 |

## Modelli valutati e non utilizzabili

Prove con prompt sintetici tramite OmniRoute (chiamata di strumenti, poi un task reale con
Copilot CLI in sandbox). Da ripetere se cambia la configurazione di OmniRoute.

| Modello | Canale OmniRoute | Esito | Data |
|---------|------------------|-------|------|
| DeepSeek V4 Pro/Flash, Kimi K2.6/K2.7, GLM 5.2, GPT-OSS 120B/20B | `cfp/…` (Cloudflare Playground, via browser automatizzato) | 503: richiede Playwright e Chromium nel container di OmniRoute | 2026-12-09 |
| DeepSeek V4, Kimi K2.7, GLM 5.3 | `dva/…` (bridge di un account Devin CLI, a consumo) | 503: bridge non configurato | 2026-12-09 |
| GPT-OSS 120B | `ddgw/tinfoil/gpt-oss-120b` (chat web di DuckDuckGo) | chiamata singola ok; in Copilot errori transitori e chiamate di strumenti restituite come testo: inutilizzabile per gli agenti | 2026-12-09 |
| Kimi, DeepSeek, GLM, GPT-OSS | `nvidia/…` (API ufficiale) | 410 `model_shutdown` (anche `gpt-oss-20b`) | 2026-12-09 |
| `auto/kimi`, `auto/glm`, `auto/deepseek` | combinazioni di OmniRoute | falliscono sui canali sopra | 2026-12-09 |
| Kimi K3.1 (senza `-pro`), Kimi K3 | `nvidia/moonshotai/…` (API ufficiale) | 404 per K3.1, 410 `model_shutdown` per K3; `kimi-k3.1-pro` invece funziona (tabella sopra). Senza il prefisso `nvidia/` OmniRoute non trova il modello | 2026-12-11 |
| Kimi K3 (max, high, low) | `dva/…` (bridge di un account Devin CLI) | 503: bridge non configurato | 2026-12-11 |

`cfp`, `dva` e `ddgw` sono canali non ufficiali (interfacce web o account in abbonamento): oltre a
non funzionare, pongono problemi di condizioni d'uso e di conservazione dei dati. Non abilitarli
senza decisione esplicita dell'utente.

## Misure per il cambio di tier

Un modello cambia tier solo con misure: fonti indipendenti più l'esito delle revisioni
frontier sui task del progetto. Chi rivede il lavoro di un modello in prova aggiunge una riga
alla sua tabella. La promozione non tocca la regola 3: un modello gratuito resta escluso da
sicurezza, segreti, dati personali e ruolo di orchestratore anche se promosso.

Criteri di promozione a frontier (esecuzione): almeno 8 task M rivisti, almeno l'80%
approvato alla prima revisione con al più correzioni minori, nessuna regressione di
sicurezza, e misure indipendenti confrontabili con i modelli frontier della tabella.
Retrocessione: due bocciature consecutive su task dello stesso tier.

### Kimi K3.1 Pro (`nvidia/moonshotai/kimi-k3.1-pro`), tier standard, in prova da 2026-12-11

Primo modello di Copilot con OmniRoute dal 2026-12-11, dopo i 429 di Nemotron 3 Ultra. Nessun
task ancora rivisto: le righe si aggiungono con le revisioni.

| Data | Progetto | Task | Effort | Esito della revisione | Correzioni del revisore | Note |
|------|----------|------|--------|-----------------------|-------------------------|------|

### Nemotron 3 Ultra (`nvidia/nvidia/nemotron-3-ultra-550b-a55b`), tier standard, in prova da 2026-12-09

Misure pubbliche (2026-12-09): SWE-bench Verified circa 69% e Terminal-Bench 2.1 circa 51%
nella misura indipendente di Vals AI (riportata da BenchLM); NVIDIA dichiara 65–74% e
54–56% a seconda dell'harness. Sullo stesso SWE-bench Verified di Vals AI (snapshot di
settembre 2026) i modelli frontier sono intorno al 95–97%. Fonti:
https://www.vals.ai/benchmarks/swebench, https://benchlm.ai/models/nemotron-3-ultra,
https://huggingface.co/nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B-NVFP4.
Esito provvisorio: resta standard; le misure sul progetto decidono.

| Data | Progetto | Task | Effort | Esito della revisione | Correzioni del revisore | Note |
|------|----------|------|--------|-----------------------|-------------------------|------|

## Esecuzione dei task

Delega decisa **dall'utente** per un harness: i task del tier indicato si eseguono con un
tier inferiore. Pianificazione, architettura e merge restano frontier; la revisione segue i due passi (regola 4). Senza
riga, ogni task si esegue con il proprio tier. `agents-coord next` ne tiene conto.

| id          | Tier del task | Tier di esecuzione | Decisione                                                      | Data       |
|-------------|---------------|--------------------|----------------------------------------------------------------|------------|
| claude-code | frontier      | standard           | utente: sviluppo su Sonnet, Opus per progettazione e revisione | 2026-12-04 |
| antigravity | frontier      | standard           | utente: delega generale estesa ad Antigravity (sviluppo su modello standard, revisione frontier; esclusi sicurezza/segreti) | 2026-12-13 |

## Modello per sub-agent

Se l'harness non può scegliere il modello di ogni sub-agent, i task sotto il tier della
sessione si eseguono in sequenza con il modello della sessione (regola 7). Ogni harness
compila la propria riga insieme alle righe dei modelli.

| id          | Modello per sub-agent | Come                                                        | Verificato |
|-------------|-----------------------|-------------------------------------------------------------|------------|
| claude-code | sì                    | parametro `model` dello strumento Agent (`haiku`, `sonnet`, `opus`); senza, eredita dalla sessione | 2026-12-03 |
| codex       | da compilare          | –                                                           | –          |
| copilot     | sì (CLI)              | `copilot -p --model <id>` lanciato come processo separato (anche da `agents-relay`: task S; con OmniRoute anche M) | 2026-12-09 |
| antigravity | sì (CLI)              | `agy -p --model <id>` lanciato come processo separato (anche da `agents-relay`) | 2026-12-08 |

Da chiarire alla prossima revisione: posizionamento di Fable 5.2
(`claude-fable-5-2`) rispetto a Opus 5.5 nel tier frontier, e piano dell'account
Claude (modelli inclusi o a consumo).
