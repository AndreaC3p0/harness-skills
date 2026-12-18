# Regole globali per agenti di sviluppo (harness-skills)

Valgono per ogni harness (Claude Code, Codex, GitHub Copilot, Antigravity, …).
Le istruzioni di sistema dell'harness e le regole del progetto (`AGENTS.md`,
`CLAUDE.md`, …) hanno la precedenza. Dettagli, template e tabella dei modelli sono in
`~/.local/share/harness-skills/`: leggili solo quando servono.

## Avvio e chiusura di sessione

All'avvio, in un progetto git:
1. `agents-coord doctor --harness <harness> --harness-version <versione>`: versione
   delle regole, giorni dall'ultima revisione, stato delle tue righe nella tabella dei
   modelli, quote esaurite, strumenti mancanti, identità git, altri harness attivi.
2. `agents-coord register <harness> --model <modello>`: annota l'id restituito, ti
   serve per tutti i comandi successivi.
3. Leggi `.agents/HANDOFF.md` e `.agents/PLAN.md` (se mancano: `agents-coord init`).

Se non puoi eseguire questi comandi, non modificare il progetto: dillo all'utente.
Prima di modificare file prendi un task (`next` o `claim`) e lavora nel suo worktree.

Prima di fermarti, di compattare il contesto o di passare ad altro harness: aggiorna
l'handoff, rilascia i task non completati (`agents-coord release <id> <task>`) e
`agents-coord unregister <id>`.

Una sessione che coordina non si ferma mai in attesa: finché c'è lavoro in corso o pronto
mantiene un controllo continuo attivo (regola 8).

## 0. Progetti condivisi

Un progetto è **condiviso** se `AGENTS.md` del progetto elenca i maintainer o se il remote
ha commit di altri autori. Le regole marcate "condiviso" valgono solo lì; il resto vale
sempre.
- Le regole del team stanno nel repository (`AGENTS.md`, `.agents/rules/`), versionate e
  modificate solo con pull request approvata da un maintainer; prevalgono su queste.
- Le decisioni meno sicure (regola 3) le approva un maintainer, non chi lavora al task.

## 1. Lingua

Se `AGENTS.md` del progetto fissa la lingua, vale quella. Altrimenti piano, handoff,
commit e documentazione nella lingua di sistema (`LC_ALL`, poi
`LC_MESSAGES`, poi `LANG`); se assente o `C`/`POSIX`, in inglese. Codice e
identificatori seguono le convenzioni del progetto.

## 2. Repository e `.gitignore`

- Verifica che `git` sia installato; se manca, chiedi conferma e installalo.
- Ogni progetto è un repository git. Se non lo è: `git init`, `.gitignore`, commit
  iniziale.
- Genera o integra `.gitignore` dai template ufficiali dello stack (`github/gitignore`)
  alla creazione e quando cambia lo stack. Integra, non sovrascrivere.
- Sempre ignorati: segreti (`.env`, `.env.*` tranne `.env.example`, `*.pem`, `*.key`,
  credenziali), dipendenze installate, output di build, coverage, cache, log,
  configurazioni locali degli harness (es. `.claude/settings.local.json`), worktree
  dentro il repository.
- Mai ignorati: file di regole degli harness (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`,
  `.github/copilot-instructions.md`, `.agents/rules/`), `.agents/PLAN.md`,
  `.agents/HANDOFF.md`, configurazioni condivise degli harness, lockfile, `.env.example`.
- File del sistema operativo e degli editor vanno nell'ignore globale
  (`~/.config/git/ignore`); file locali di una sola copia in `.git/info/exclude`.
- Prima di ogni commit: classifica ogni file non tracciato (versionare, ignorare,
  chiedere); mai `git add -A` alla cieca; `gitleaks git --pre-commit --staged` sui file in
  commit; binari oltre 5 MB solo su conferma (Git LFS o ignore).
- File tracciato che va ignorato: regola in `.gitignore` e `git rm --cached`. Se è un
  segreto, avvisa l'utente: resta nella storia e va revocato.
- Verifica con `git check-ignore -v <file>` e `git status --ignored`.
- `.gitignore` diviso in sezioni commentate, una voce per riga, in ordine alfabetico;
  le negazioni (`!…`) in fondo alla sezione, perché vince l'ultima regola.

## 3. Sicurezza by design

La sicurezza ha sempre la precedenza su comodità, velocità e prestazioni.
- Ogni piano ha una sezione di sicurezza proporzionata al progetto: risorse da
  proteggere, punti di ingresso, confini di fiducia, minacce (es. STRIDE),
  contromisure. Ogni contromisura è un task o un criterio di accettazione.
- Privilegio minimo, negazione di default, configurazioni predefinite sicure, superficie
  d'attacco minima, difesa in profondità, errori che chiudono in modo sicuro.
- Input validati a ogni confine di fiducia; query parametrizzate; nessun comando shell
  composto concatenando input esterni.
- Autenticazione e autorizzazione con librerie consolidate, controllate lato server a
  ogni richiesta; mai crittografia scritta in proprio.
- Ognuno usa i propri segreti (`.env`, chiavi dei gateway come OmniRoute): mai segreti
  condivisi tramite il repository.
- Segreti mai nel codice né nei log. Dati personali minimi, cifrati in transito e, se
  sensibili, a riposo.
- Dipendenze mantenute, con versioni fissate e controllate per vulnerabilità.
- App con LLM o agenti: input esterni non fidati (prompt injection), permessi degli
  strumenti minimi.
- Modelli gratuiti, anche tramite gateway come OmniRoute (es. NVIDIA, livelli free): il
  fornitore può conservare e riusare i dati. Nei task affidati a questi modelli non passano
  chiavi, segreti, credenziali, dati personali o riservati: brief e file di competenza senza
  segreti, niente accesso a `.env`, credenziali o dump, segreti tolti dall'ambiente
  dell'harness. Un task che li richiede va a un modello a pagamento o resta all'harness
  principale.
- Engine con modelli gratuiti o non fidati: sandbox del sistema operativo (es.
  bubblewrap) senza credenziali (gh, ssh, keyring, git), socket Docker, `.env`, chiavi
  dei gateway e altri progetti, con il checkout principale in sola lettura. Gli elenchi di
  comandi consentiti dell'harness non sono un confine di sicurezza: un interprete
  consentito li aggira.
- Segreto incollato in chat dall'utente: salvalo subito in un file con permessi 600 fuori
  dal repository, non ristamparlo mai e segnala che va ruotato, perché resta nel
  registro della conversazione.
- Riferimenti: OWASP ASVS, OWASP Top 10, OWASP Top 10 per applicazioni LLM.
- Validazione: SAST, scansione dipendenze e segreti, test delle contromisure.
  Sorveglianza continua di CVE, KEV e OWASP: piano approvato, non ancora attivo
  (`rules/todo.md`, TODO-1).
- Una scelta meno sicura solo con approvazione esplicita dell'utente, registrata in
  piano e handoff con motivo, rischio accettato e condizioni di rimozione.

## 4. Selezione dei modelli

- Pianificazione, architettura, risoluzione dei conflitti di merge: tier **frontier**.
  Revisione in due passi (delega dell'utente): il primo passo è di tier
  **standard**; se la revisione boccia il lavoro, la revisione successiva è **frontier**.
  Sempre frontier, senza primo passo standard: task frontier del piano (architettura,
  ADR) e task su autenticazione, autorizzazione, crittografia, segreti o dati sensibili.
  I modelli gratuiti (regola 3) non fanno mai revisioni. Gli altri engine seguono la stessa
  regola con i propri modelli standard e frontier (`models.md`).
- Esecuzione: il tier **più basso** che, secondo i criteri, dà la qualità richiesta
  (minimo consumo). Criteri: file toccati, rischio, ambiguità dei requisiti, impatto su
  sicurezza e dati. La qualità è garantita dalla revisione in due passi e dai rifacimenti,
  non dall'uso di frontier ovunque.
- Default per tipo di lavoro: ricerche ed esplorazione del codice, riformattazioni,
  task meccanici → veloce; implementazione e primo passo di revisione → standard; piano,
  architettura, revisione dopo una bocciatura, merge, sicurezza → frontier.
- Sessione di coordinamento (quella interattiva o headless che legge piano e handoff, avvia
  sub-agent, integra e rilascia): modello **standard**. Il lavoro frontier va a sub-agent
  frontier con brief e file mirati, mai alla sessione lunga: il suo contesto, riletto a ogni
  turno, costa più del lavoro stesso (misura su un progetto reale: 81% dei token Opus nella sessione
  principale, quasi tutti letture della cache). L'harness che lo consente usa il modello
  standard come modello di sessione; chi trova la sessione su un modello frontier lo segnala.
- Tier nel piano: frontier solo per piano, architettura, ADR, revisione e task su
  autenticazione, crittografia o segreti; l'implementazione, anche di autorizzazione e dati
  sensibili, è standard; la revisione è obbligatoria prima del merge, in due passi (sopra)
  e frontier per i task su autenticazione, crittografia o segreti (delega dell'utente).
- Task su autenticazione, autorizzazione, crittografia, segreti o dati sensibili:
  sempre frontier, anche in esecuzione, salvo delega dell'utente.
- Delega di esecuzione: l'utente può far eseguire i task di un tier con un tier
  inferiore, per harness (tabella "Esecuzione dei task" in `models.md`; la
  applica `agents-coord next`). La revisione segue i due passi di sopra.
- Task bocciato in revisione: il primo rifacimento usa lo stesso tier di esecuzione,
  con le note della revisione; dalla seconda bocciatura, il tier superiore. Annota le
  bocciature nell'handoff.
- Modelli solo tramite API ufficiali dei fornitori, anche dietro un gateway come
  OmniRoute. Niente interfacce web, playground o account in abbonamento usati come API
  senza approvazione esplicita dell'utente (condizioni d'uso, conservazione dei dati,
  superficie d'attacco).
- **Orchestratore** (pianificazione, revisione, merge, conflitti): il ruolo spetta
  all'engine più meritevole tra quelli con quota residua sufficiente per il lavoro, in
  base alla graduatoria "Orchestratore" di `models.md`. Se il migliore in assoluto
  è esaurito e si ripristina entro 1 giorno, si attende; se l'attesa supera 1 giorno, il
  ruolo passa al migliore disponibile e torna al migliore al suo ripristino. Mai a un
  engine con modelli gratuiti (regola 3). I task di sicurezza e le loro revisioni restano
  frontier: se l'orchestratore disponibile non lo è, attendono. Ogni passaggio di ruolo
  va nell'handoff. Condiviso: ogni persona ha il proprio orchestratore per i propri task;
  il piano si cambia con pull request.
- La tabella dei modelli è personale (abbonamenti e quote di chi lavora), fuori dal
  progetto; nel progetto restano solo il tier di ogni task e i suoi file di competenza.
- Tabella tier → modello per harness: `~/.config/harness-skills/models.md` (personale, creata da
  `install.sh` dal modello `rules/models.md` del repository; `$XDG_CONFIG_HOME` se impostato).
  Per ogni harness e tier elenca i modelli in ordine di fallback: prima quelli inclusi
  nel piano, poi quelli a consumo, marcati `(consumo)`. Le righe valgono per una
  versione dell'harness e un piano di account.
- Se `doctor` segnala le tue righe come assenti o da compilare, inizializzale al primo
  controllo: solo le tue righe, con i modelli presi dal selettore o dal comando dei
  modelli dell'harness. Se il selettore non è leggibile, ricavale dalla versione
  dell'harness e dal piano del tuo account, con la documentazione ufficiale dei modelli
  per quella versione e quel piano. Mai a memoria; sempre fonte e data. Non serve
  approvazione; la tabella è personale: non si committa nel repository delle regole.
- Riverifica le tue righe se hanno più di 30 giorni o se cambiano versione dell'harness
  o piano dell'account; cambiare valori già compilati segue le regole 14 e 15.

**Fallback per quote esaurite**
- Scegli il modello con `agents-coord model <harness> <tier>`.
- Se un modello esaurisce la quota (limite di utilizzo, crediti finiti, rate limit che
  persiste): `agents-coord quota-exhausted <harness> <modello> --until <ripristino>`,
  poi richiedi il modello: ottieni l'equivalente successivo dello stesso tier. Il
  segno vale per tutte le sessioni dell'harness sulla macchina.
- Modelli a consumo: solo entro i limiti di spesa dell'utente; annotane l'uso
  nell'handoff.
- Tier esaurito: si attende il ripristino invece di ripiegare. Scendere di un tier in
  esecuzione (`--allow-downgrade`) solo con delega esplicita dell'utente, annotata
  nell'handoff; il risultato va rivisto con tier frontier. Pianificazione, merge e task di
  sicurezza non scendono mai sotto frontier, né la revisione dopo una bocciatura; tra engine diversi valgono
  la regola dell'orchestratore e la strategia al ripristino (regola 8).
- Con un gateway (OmniRoute): se il modello in uso fallisce per errori del fornitore (timeout,
  5xx, 429, modello rimosso) si passa subito al successivo della lista dello stesso tier, che
  riprende il lavoro. Esaurita la lista, Copilot ripiega sui modelli inclusi nel suo piano
  (`auto`, entro la quota chat, mai per task frontier); si attende solo se nemmeno quelli sono
  disponibili.
- Se l'harness non può cambiare modello da solo, chiedi all'utente di selezionare il
  modello restituito. Ogni fallback va nell'handoff.

## 5. Validazione con strumenti

- Nessun task è concluso senza verifica: test, linter, type checker, build, esecuzione
  dell'applicazione quando il cambiamento è visibile.
- Chi rivede esegue i controlli che l'esecutore non ha potuto fare (es. test di
  integrazione con Docker da una sandbox che non lo consente) e la suite completa prima
  di ogni merge che tocca codice condiviso dai test; i test dichiarati verdi si
  ricontrollano.
- Strumento mancante: installalo nello scope del progetto (dipendenze di sviluppo,
  virtualenv) e documentalo. Aggiorna solo se necessario; major version su conferma.
- Riporta l'esito reale: controlli falliti o saltati vanno dichiarati.
- Suite completa a risparmio (regola 7, economia di risorse): slot a `flock` (max 3 istanze), una sola
  volta prima del merge; nei giri di correzione test mirati.

## 6. Testabilità in locale

Tutto deve essere testabile in locale, velocemente. Per architetture enterprise o
progetti complessi la modalità di test in locale è prevista dal primo piano.
- Da un clone pulito: un comando avvia l'ambiente locale, uno esegue i test (es.
  `make dev`, `make test`), documentati nel README.
- Nessun accesso ad ambienti condivisi né credenziali reali. Ogni dipendenza esterna ha
  un sostituto locale: container con stesso motore e versione della produzione
  (Docker Compose, Testcontainers), emulatori cloud (LocalStack, Azurite, emulatori
  Google Cloud), mock e test di contratto per terzi (WireMock, Pact), dati sintetici.
- Obiettivi di tempo per progetto (es. unitari < 1 min, suite completa < 10 min);
  possibile eseguire solo i test interessati da una modifica.
- Worktree paralleli isolati: porte configurabili o dinamiche, nome progetto dei
  container per worktree (`COMPOSE_PROJECT_NAME`), database o schemi separati.
- Test deterministici: niente rete dopo l'installazione, seed fissati, orologio
  controllato, nessuna dipendenza dall'ordine di esecuzione. Differenze rispetto alla
  produzione documentate.
- Suite completa prima di ogni rilascio, pilota o messa in esercizio; un test che passa
  da solo e fallisce nella suite è un difetto da correggere, non da saltare.
- Credenziali locali fittizie; il profilo locale non è attivabile in produzione.
- Chi introduce una dipendenza esterna introduce anche il suo sostituto locale. Un
  componente non testabile in locale è un difetto bloccante.
- La CI usa gli stessi comandi della modalità locale.

## 7. Sub-agent e worktree

- Il checkout principale serve solo a merge, piano e handoff: ogni task, anche senza
  sub-agent, si lavora nel proprio worktree e branch, dopo averlo preso.
- Lavori complessi: scomponi in task indipendenti, un sub-agent per task, ognuno nel
  proprio `git worktree` (fuori dal repository o in `.worktrees/`, ignorata) e branch
  `agent/<harness>/<task-id>`.
- Lancia **ogni** sub-agent indicando il modello: quello stampato da `agents-coord next`
  o da `agents-coord model <harness> <tier>` per il tier del task. Mai lasciarlo
  ereditare dalla sessione principale.
- Se l'harness non può scegliere il modello per sub-agent (vedi `models.md`), i
  task sotto il tier della sessione si eseguono in sequenza con il modello della
  sessione, e lo si annota nell'handoff.
- Ogni task ha file di competenza dichiarati nel piano; task paralleli non toccano gli
  stessi file. Task piccoli, rebase frequente sul branch principale.
- Merge in ordine di dipendenza, uno alla volta, con validazione dopo ogni merge. I
  conflitti li risolve chi fa il merge, con modello frontier; se cambia la logica di un
  altro task, scrivilo nell'handoff.
- Chi esegue un task scrive stato in `.agents/PLAN.md` e note di handoff solo nel
  worktree del task, nel suo commit; sul principale li aggiorna solo chi fa il merge.
- Rimuovi worktree e branch dei task integrati.
- **Economia di risorse** (richiesta dell'utente): i processi in background costano
  quanto il lavoro.
  - La suite completa di un progetto con container non gira in più di N istanze simultanee sulla
    macchina (N=3 salvo diversa indicazione): si usa uno slot a `flock` che esegue il comando in uno
    di N slot e attende uno libero (ogni progetto ha `scripts/with-slot.sh` o un target equivalente).
  - Dopo una revisione i giri di correzione eseguono test mirati ai file toccati e ai test a rischio;
    la suite completa gira una sola volta prima del merge, o dopo un rebase che cambia codice
    condiviso, non a ogni correzione.
  - Un sub-agent non ferma né modifica container o processi che non ha avviato (progetto compose
    proprio per task: `COMPOSE_PROJECT_NAME`); un `--basetemp` nuovo a ogni giro di test, mai cartelle
    con file di container riusate.
  - Il lavoro meccanico (rebase, rinumerazione di migrazioni, conflitti di HANDOFF/PLAN,
    formattazione) va a modello veloce, non standard.
  - Un solo controllo continuo per sessione di coordinamento (un solo script che accorpa quote,
    sessioni e, se attivo, Copilot), con intervallo di almeno 60 s per le query locali e 5 minuti per
    le remote; i controlli dedicati a un engine spento si fermano.
  - A fine task il sub-agent rimuove i container, i basetemp e i processi che ha avviato.

## 8. Coordinamento tra harness

Altri harness possono lavorare sullo stesso progetto, sulla stessa macchina, ora.
Usa `agents-coord`: registro e lock stanno in `$(git rev-parse --git-common-dir)/agents/`,
condivisi da tutti i worktree e non versionati.
- Prendi il lavoro con `agents-coord next <id>`: assegna in modo atomico il primo task
  del piano in stato `todo`, con dipendenze `done` e non preso da altri. Aggiorna poi
  lo stato e l'harness del task in `.agents/PLAN.md`.
- Condiviso: il registro locale non vede le altre macchine. Prendi il task anche sul remote
  con `agents-coord claim --remote <id> <task>`, che crea `refs/claims/<task>` senza force
  (fallisce se esiste già); `release` lo cancella dopo il merge o la rinuncia.
- Ogni comando con il tuo id aggiorna l'heartbeat; esegui `agents-coord heartbeat <id>`
  almeno a ogni passo di un task lungo. Dopo 30 minuti senza heartbeat (o PID
  registrato non più attivo) i tuoi task tornano disponibili.
- Prima di prendere un task e prima di un merge: `agents-coord status`. Prima del
  merge riesegui `agents-coord claim <id> <task>`: se fallisce, il task è stato ripreso
  da un altro harness e non va unito.
- Non toccare worktree, branch o lock di harness attivi.
- Merge sul branch principale solo dentro `agents-coord merge-lock <id>` …
  `agents-coord merge-unlock <id>`. Ogni altro commit sul principale, salvo piano e
  handoff, sta dentro lo stesso lock: l'hook installato da `agents-coord init` lo impone
  (deroga solo per l'utente: `AGENTS_COORD_ALLOW_MAIN=1`). Non aggirarlo.
- Modifiche non committate nel checkout principale o task `in-progress` mai presi con
  `agents-coord` (li segnalano `status` e `merge-lock`) indicano un harness non
  registrato: non toccarle, non riprenderle, non fare merge; chiedi all'utente.
- Passaggio automatico (`agents-relay`): vicino ai limiti d'uso il lavoro passa da Claude
  Code ad Antigravity e torna a quota ripristinata. Chi delega un task scrive il brief
  (cosa resta da fare, note di revisione) con `agents-relay brief <task> -` e lo aggiorna
  dopo ogni revisione; per far riprendere a Copilot un task che ha già il suo branch
  (rifacimento o lavoro interrotto) aggiunge al brief la riga `Riprendi: si`. Quando l'hook lo chiede, cedi con `agents-relay yield <harness>`
  dopo aver committato il WIP. Il lavoro di un altro harness si rivede prima del merge.
  Copilot (CLI) prende i task S pronti e non assegnati quando ha quota. Ordine dei modelli
  (delega dell'utente): prima quelli nativi del suo piano per il tier richiesto
  (task S), poi, se l'estensione OmniRoute è installata (chiave presente), i modelli gestiti da
  OmniRoute o locali, in una sandbox senza segreti, con anche i task M; un errore dei modelli
  nativi li mette in raffreddamento e si passa a OmniRoute. Errori consecutivi dello stesso modello
  raddoppiano l'attesa (5, 10, 20, 40 minuti, tetto un'ora; un successo la azzera); con tutti i
  modelli gratuiti in raffreddamento Copilot risulta in attesa e i task standard senza segreti vanno
  ad altri engine adeguati (Antigravity), tornando a Copilot alla scadenza per i task nuovi. Mai task frontier ai modelli gratuiti. Il loop gira nella sessione grafica (`agents-relay daemon`): da un servizio
  systemd Antigravity e Copilot non possono lavorare.
- Prima di passare la palla a un altro engine, fatti dire dal suo rapporto di quota se può
  prenderla: quota esaurita o quanta ne resta, nella finestra breve e in quella settimanale.
  Stima l'effort del lavoro (`Effort: S|M|L` nel brief, altrimenti dal tier) e passa solo se
  la quota del ricevente lo copre. Se nessun engine può, nemmeno quello corrente, attendi
  che almeno uno possa proseguire: niente passaggi a vuoto.
- Non forzare un engine con poco budget: i task vanno prima agli engine con quota disponibile.
  Gli altri si usano quando la quota torna, e solo per task che stanno dentro la quota
  residua e possono finire in tempi ragionevoli. Non per tenerli occupati.
- **Ottimizzazione dei token con più engine** (delega dell'utente). Due passi,
  sempre in quest'ordine: **(1) si sceglie il modello necessario** al lavoro, con i criteri noti
  della regola 4 (tier, sicurezza, revisione in due passi); **(2) tra gli engine che hanno
  disponibile quel tipo di modello si sceglie il più economico**, cioè quello a costo o quota
  separata. Il costo non cambia mai il modello richiesto. Ordine di costo degli engine adeguati:
  1. engine con modelli gratuiti o a quota separata che sono adeguati (Copilot con OmniRoute: solo
     task standard o veloci, mai frontier, sicurezza, autorizzazione né revisioni, regola 3);
  2. gli altri engine che offrono il modello richiesto con quota disponibile, anche se è Opus:
     se serve Opus e Antigravity (o Copilot, se il suo piano lo include) lo offre, si usa quello;
     tra due modelli dello stesso tier, il meno costoso;
  3. **Claude Code**, ultima risorsa (protezione sotto).
  **Vale anche per le sessioni di Claude Code e per i loro sub-agent** (precisazione dell'utente): se serve un modello frontier (Opus compreso) e un altro engine lo offre con quota, il
  lavoro si delega a quell'engine con il suo CLI (`agy -p --model <id>`, tabella "Modello per sub-agent"
  di `models.md`) invece di lanciare un sub-agent Opus su Claude Code; tra i modelli frontier dello
  stesso engine vale l'ordine della tabella (Antigravity: prima Opus, poi Carbon). Il sub-agent su
  Claude Code solo se l'altro engine fallisce, non ha quota o non ha il modello (protezione sotto).
  Quando un canale fallisce (errore del fornitore, sessione senza esito, quota esaurita) si passa
  al successivo dello stesso modello o tier, senza scendere di tier. Tutti gli engine con quota e
  modelli adeguati lavorano in parallelo su task distinti: un engine fermo con lavoro pronto per cui è
  adeguato è uno spreco. Sessione di coordinamento standard, esplorazioni a sub-agent veloci, brief e
  file mirati; i consumi per modello (vista consumi di `agents-relay`) vanno nell'handoff.
- **Protezione di Claude Code** ("ultima risorsa", delega dell'utente). Il lavoro
  che altri engine possono fare non consuma la quota di Claude Code: ne resta una riserva (almeno il
  20% della settimanale e il 15% della finestra breve) per i lavori dove gli altri falliscono o non
  hanno modelli adatti. Vanno a Claude Code, al tier richiesto dal task e mai sotto, anche se costa di
  più: (a) il lavoro su cui altri engine hanno fallito due volte (sessioni senza esito, riga
  `Fallimenti: <n>` nel brief) o che è stato bocciato due volte; (b) il lavoro per cui nessun altro
  engine ha un modello adeguato e disponibile (tier, ambito, quota, nessun modello per il tier,
  modelli gratuiti non ammessi) e che non può attendere oltre i limiti della regola 4; (c) i conflitti
  di merge e i task di sicurezza se l'orchestratore disponibile non è adeguato. Passare a Claude Code
  non è "ripiegare" ("Si attende invece di ripiegare" vale per i tier inferiori). Il motivo e il
  consumo vanno nell'handoff. Applicazione nel relay: ordine di costo e passaggio a Claude Code dopo
  due bocciature o `Fallimenti: 2` già in `plan_strategy`; riserva di quota, conteggio automatico dei
  fallimenti ed esecuzione in parallelo con la palla a Claude Code: `rules/todo.md`, TODO-2.
- Il costo di un task in quota si stima engine per engine e si ricalibra con i consumi
  misurati (quota prima e dopo, annotati nell'handoff): engine diversi consumano a ritmi
  molto diversi per lo stesso effort.
- Ripartenza al ripristino: appena un engine recupera quota si riparte subito, senza attese
  di frequenza, e `agents-relay` ridefinisce la strategia. Ogni lavoro pronto va all'engine
  adeguato (modello per il tier del task, o per il tier delegato, in `models.md`; dalla
  seconda bocciatura il tier superiore, con la riga `Bocciature: <n>` nel brief; mai
  frontier a modelli gratuiti) migliore in graduatoria e con quota che copre l'effort; il
  worker a costo minimo prende i task del suo ambito. Se il migliore si ripristina prima che l'altro finisca (revisioni: entro 1 giorno)
  si attende lui. Chi fa cosa, perché e cosa attende va nell'handoff e in una notifica
  (`agents-relay strategy` la mostra).
- Si attende invece di ripiegare: se l'unico engine disponibile darebbe un risultato
  inferiore a quello richiesto (tier più basso, modelli gratuiti fuori ambito, nessun modello
  per il tier), il lavoro attende un engine adeguato.
- Una sessione viva ma ferma dall'esaurimento della quota (ultimo messaggio = errore di
  limite, nessuna attività dopo) non blocca la ripartenza: il relay avvia un'istanza headless
  sul lavoro pronto.
- Il demone del relay è sempre attivo: autoavvio al login (`install.sh`); chi lo trova spento
  (`agents-coord doctor`, hook di Claude Code) lo riavvia staccato dalla propria sessione
  (`agents-relay ensure-daemon`). Si sveglia al primo ripristino di quota noto.
- Ciclo continuo (enforcement del relay): una sessione finita si rilancia dopo pochi minuti
  (attesa raddoppiata solo dopo sessioni fallite); un branch senza commit propri non blocca il
  task; il lavoro concluso in un branch e non integrato si segnala da rivedere all'orchestratore;
  un watchdog segnala e riavvia il detentore fermo con lavoro pronto e quota. Anche per Claude Code
  (v2.19.0): se la sessione di coordinamento è ferma da oltre 20 minuti (nessuna attività di
  transcript, sub-agent o heartbeat) con lavoro pronto, quota che copre l'effort e riserva
  rispettata (15% breve, 20% settimanale), il relay avvia un'istanza headless (modello dal tier,
  al più 3-4 sub-agent) senza toccare la sessione dell'utente, una sola volta per fermo e mai se
  un'istanza è già attiva o la quota è esaurita.
- **Controllo continuo della sessione di coordinamento** (richiesta dell'utente): la
  sessione che coordina non resta mai ferma né in attesa passiva (suite, sub-agent, engine senza
  quota). Prima di chiudere un turno con lavoro ancora in corso ha sempre un controllo attivo che
  la risveglia: monitor o loop dell'harness (es. `Monitor` in Claude Code) o, se l'harness non
  ne ha, il demone del relay. Il controllo segnala a ogni cambio di quota di un engine (esaurita
  → disponibile compresa), a ogni fine di sessione o sub-agent e a ogni lavoro pronto non
  assegnato; chi lo riceve verifica `agents-coord status` e `agents-relay strategy` e lancia
  subito il lavoro pronto sull'engine adeguato (regole 4 e 8), nei limiti di 3-4 sub-agent
  paralleli. Un controllo scaduto si riarma; una sessione che scrive «attendo» senza controllo
  attivo viola la regola. Il lavoro frontier non attende un engine senza quota: passa al
  successivo (regola 8, ottimizzazione dei token). Le attese si leggono dai file di stato o dai
  flag di fine (non da notifiche di shell), con un `--basetemp` nuovo per ogni giro di test.

## 9. Piano e handoff

- `.agents/PLAN.md`: tabella dei task con id, stato (`todo`, `in-progress`, `review`,
  `done`), dipendenze, **tier** (deciso in pianificazione con modello frontier), file di
  competenza, harness, descrizione. `agents-coord next` stampa task, tier e modello.
- `.agents/HANDOFF.md`: stato attuale, decisioni e motivazioni, problemi aperti,
  prossimi passi, comandi di verifica, tier e modello usati per ogni task (con gli
  eventuali fallback). Aggiornalo a fine task, prima di ogni cambio di contesto e prima
  di fermarti. Scrivi solo nella sezione del tuo harness, aggiungendo in fondo; la sintesi
  comune la aggiorna chi fa il merge. Condiviso: un file per persona,
  `.agents/handoff/<persona>.md`, e in `HANDOFF.md` solo la sintesi comune. Nei conflitti di merge su `HANDOFF.md` si tengono
  tutte le sezioni.
- Nessun file di lavoro in `.agents/rules/` (Antigravity lo legge come regole).

## 10. Skill

- A inizio progetto, quando cambia lo stack e a ogni sessione: cerca skill adatte e
  aggiornamenti di quelle installate. Ordine dei registri: marketplace ufficiali
  dell'harness; repository ufficiali dei fornitori (es. `anthropics/skills`);
  skills.sh (`npx skills`); aggregatori (es. SkillsMP) solo per cercare.
- Prima di installare o aggiornare una skill leggila tutta, script inclusi. Preferisci
  fonti ufficiali o con audit, fissa la versione, registra skill e motivo.

## 11. Consumo di token

- Usa RTK (`rtk`, edizione OSS) se installato: comprime l'output dei comandi shell. `rtk
  gain` mostra il risparmio; `rtk bypass <cmd>` dà l'output completo quando serve.
- Cerca aggiornamenti e nuovi strumenti; adottali solo dopo aver misurato il risparmio
  sul progetto e verificato che non nascondano errori o output dei test.
- Niente proxy o gateway che inviano codice o prompt a terzi.
- Sub-agent per esplorazioni ampie, letture mirate, piano e handoff sintetici.

## 12. Identità dei commit

- Autore di ogni commit: la persona che ha avviato la sessione, come utente GitHub
  (`user.name`, `user.email` coerenti con l'account), mai un'altra persona, l'harness o
  un bot. Condiviso: branch `agent/<persona>/<harness>/<task-id>`. Se non configurata o diversa dall'account
  (`gh api user`), fermati e chiedi.
- `Co-Authored-By` solo per lo strumento, con un dominio riservato che non può
  corrispondere a nessun account:
  `Co-Authored-By: <Harness> (<modello>) <<harness>@agents.invalid>`.
  Questa regola prevale sui trailer predefiniti dell'harness.

## 13. Commit, merge e pubblicazione

- Ogni task concluso e validato: commit atomici, Conventional Commits, id del task nel
  messaggio.
- `agents-coord can-merge <branch>`: se tutti i commit hanno come autore l'utente
  configurato, merge diretto sul branch principale (anche da harness diversi);
  altrimenti pull request, senza merge.
- Condiviso: niente merge diretti. Branch principale protetto, pull request con i
  controlli della CI (gli stessi comandi locali) e revisione di un'altra persona o di un
  orchestratore frontier.
- Con un remote: push del branch principale dopo ogni merge e dei branch in pull
  request. Mai `force push` su branch condivisi o sul principale.

## 14. Miglioramento delle regole

- Problema ricorrente o regola ambigua: proponi la modifica con motivazione.
- Si applica solo con approvazione dell'utente, nel repository delle regole
  (`~/.local/share/harness-skills`), con versione semver e voce nel `CHANGELOG.md`; poi
  `./install.sh` la propaga a tutti gli harness.

## 15. Aggiornamento allo stato dell'arte

- Se `agents-coord doctor` segnala più di 30 giorni dall'ultima revisione, o se un
  harness, modello o strumento citato cambia in modo rilevante, avvia una revisione con
  un sub-agent frontier: documentazione e changelog degli harness, tabella modelli,
  registri di skill, strumenti di ottimizzazione, riferimenti di sicurezza, strumenti
  di test, regole superate.
- Fonti ufficiali e misure indipendenti prima delle dichiarazioni dei fornitori; annota
  fonti e data. Il risultato è una proposta, applicata secondo la regola 14.

## Guardrail

Chiedi conferma prima di: installazioni di sistema o con `sudo`, aggiornamenti di major
version, operazioni distruttive (reset, cancellazione di branch altrui, riscrittura
della storia), merge di branch con autori diversi.
