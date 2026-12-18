# Tier → modello per harness

Le regole parlano solo di tier. Questa tabella li traduce nei modelli di ogni harness.

**Questo è il modello generico del repository.** La tabella vera è personale (abbonamenti, piani e
quote di chi lavora) e sta fuori dal repository, in `~/.config/harness-skills/models.md`
(`$XDG_CONFIG_HOME/harness-skills/models.md`): `install.sh` la crea da questo modello se manca, e
`agents-coord` e `agents-relay` leggono quella, poi questo file. Non si committano i valori personali.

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

Graduatoria di merito per il ruolo di orchestratore (regola 4): pianificazione, revisione,
merge e conflitti. Vince il primo con quota residua sufficiente; se il primo è esaurito e si
ripristina entro 1 giorno si attende. Esclusi gli engine con soli modelli gratuiti (regola 3).
Il merito si rivede con le revisioni: bocciature e correzioni del revisore annotate
nell'handoff.

| Posizione | Harness | Modello | Motivo | Data |
|-----------|---------|---------|--------|------|

## Misure per il cambio di tier

Un modello cambia tier solo con misure: fonti indipendenti più l'esito delle revisioni
frontier sui task del progetto. Chi rivede il lavoro di un modello in prova aggiunge una riga
alla sua tabella (data, progetto, task, effort, esito della revisione, correzioni del revisore,
note). La promozione non tocca la regola 3: un modello gratuito resta escluso da
sicurezza, segreti, dati personali e ruolo di orchestratore anche se promosso.

Criteri di promozione a frontier (esecuzione): almeno 8 task M rivisti, almeno l'80%
approvato alla prima revisione con al più correzioni minori, nessuna regressione di
sicurezza, e misure indipendenti confrontabili con i modelli frontier della tabella.
Retrocessione: due bocciature consecutive su task dello stesso tier.

## Esecuzione dei task

Delega decisa **dall'utente** per un harness: i task del tier indicato si eseguono con un
tier inferiore. Pianificazione, architettura e merge restano frontier; la revisione segue i due passi (regola 4). Senza
riga, ogni task si esegue con il proprio tier. `agents-coord next` ne tiene conto.

| id          | Tier del task | Tier di esecuzione | Decisione                                                      | Data       |
|-------------|---------------|--------------------|----------------------------------------------------------------|------------|

## Modello per sub-agent

Se l'harness non può scegliere il modello di ogni sub-agent, i task sotto il tier della
sessione si eseguono in sequenza con il modello della sessione (regola 7). Ogni harness
compila la propria riga insieme alle righe dei modelli.

| id          | Modello per sub-agent | Come                                                        | Verificato |
|-------------|-----------------------|-------------------------------------------------------------|------------|
| claude-code | sì                    | parametro `model` dello strumento Agent (`haiku`, `sonnet`, `opus`); senza, eredita dalla sessione | 2026-12-03 |
| codex       | da compilare          | –                                                           | –          |
| copilot     | sì (CLI)              | `copilot -p --model <id>` lanciato come processo separato (anche da `agents-relay`) | 2026-12-09 |
| antigravity | sì (CLI)              | `agy -p --model <id>` lanciato come processo separato (anche da `agents-relay`) | 2026-12-08 |
