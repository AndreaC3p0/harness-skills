# Richiesta: regole globali per agenti di sviluppo multi-harness

## Obiettivo

Genera un insieme di **regole globali** valide per ogni harness di sviluppo con agenti
(Claude Code, Antigravity IDE, GitHub Copilot, Codex e altri), in modo che più harness
possano lavorare **in parallelo sullo stesso progetto e sulla stessa macchina** senza
pestarsi i piedi, con risultati verificati, storia git pulita e consumo di token contenuto.

## Output atteso

1. **Una sola fonte di verità**: un file di regole canonico (`AGENTS.md`), scritto in
   modo neutro rispetto all'harness.
2. **Adattatori per harness**: per ciascun harness, il file di regole nativo che punta o
   rimanda al file canonico (symlink, import o copia generata), sia a livello globale
   (utente) sia di progetto. Posizioni note, da riverificare sulla documentazione
   corrente al momento della generazione:

   | Harness        | Globale                                   | Progetto                                   |
   |----------------|-------------------------------------------|--------------------------------------------|
   | Claude Code    | `~/.claude/CLAUDE.md`                     | `CLAUDE.md` (può importare `@AGENTS.md`)   |
   | Codex          | `~/.codex/AGENTS.md`                      | `AGENTS.md`                                |
   | GitHub Copilot | da verificare                             | `.github/copilot-instructions.md`, `AGENTS.md` |
   | Antigravity    | `~/.gemini/GEMINI.md` o `~/.gemini/AGENTS.md` | `AGENTS.md`, `GEMINI.md`, `.agents/rules/*.md` |

   Attenzione: Antigravity e Gemini CLI condividono `~/.gemini/GEMINI.md`.
3. **Script di installazione/verifica** idempotente che installa le regole, controlla i
   prerequisiti, cerca aggiornamenti e segnala cosa manca.
4. **Template** dei file di coordinamento (piano, handoff, registro harness) descritti sotto.

Le regole devono essere imperative, brevi e verificabili: ogni regola dice cosa fare,
quando e come si controlla che sia stata rispettata.

## Lingua

- Regole generate, messaggi di commit, piano e handoff sono scritti nella **lingua di
  sistema**, ricavata dalla locale (`LC_ALL`, `LC_MESSAGES`, `LANG`).
- Se la locale non è impostata o è `C`/`POSIX`, usa l'**inglese**.

## Regole da generare

### 1. Prerequisiti e repository

- Verifica che `git` sia installato; se manca, installalo con il gestore pacchetti del
  sistema (vedi *Guardrail*: un'installazione di sistema richiede conferma).
- Ogni progetto deve essere un repository git. Se non lo è: `git init`, `.gitignore`
  adeguato allo stack (vedi regola 2), commit iniziale.

### 2. Gestione automatica di `.gitignore`

L'agente decide da solo cosa versionare e cosa ignorare, seguendo queste regole, e
chiede solo nei casi dubbi.

- **Creazione**: alla creazione del repository e quando cambia lo stack (nuovo
  linguaggio, framework, package manager), genera o integra `.gitignore` partendo dai
  template ufficiali per lo stack (es. `github/gitignore`). Integra sempre: mai
  sovrascrivere voci esistenti.
- **Sempre ignorati**:
  - segreti e credenziali: `.env`, `.env.*` (tranne `.env.example`), chiavi (`*.pem`,
    `*.key`), file di credenziali, token;
  - dipendenze installate: `node_modules/`, `.venv/`, `vendor/` quando non è versionato
    per scelta del progetto;
  - output di build, coverage, cache, log, file temporanei;
  - configurazioni locali degli harness (es. `.claude/settings.local.json`) e cache
    degli strumenti di ottimizzazione token;
  - worktree creati dentro il repository (es. `.worktrees/`); meglio ancora crearli
    fuori dal repository.
- **Sempre versionati** (mai ignorati):
  - file di regole e adattatori degli harness (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`,
    `.github/copilot-instructions.md`, `.agents/rules/`);
  - piano e handoff (`.agents/PLAN.md`, `.agents/HANDOFF.md`);
  - configurazioni condivise degli harness (es. `.claude/settings.json`);
  - lockfile dei package manager e file necessari a riprodurre build e test;
  - `.env.example` e gli altri template senza valori reali.
- **Dove scrivere la regola di esclusione**:
  - `.gitignore` del progetto: file generati dal progetto, comuni a chiunque lo cloni;
  - `.git/info/exclude`: file locali di quella sola copia di lavoro;
  - ignore globale dell'utente (`core.excludesFile`, default `~/.config/git/ignore`):
    file del sistema operativo e degli editor (`.DS_Store`, `.idea/`, `*.swp`), che non
    vanno nel `.gitignore` del progetto.
- **Controllo prima di ogni commit**:
  - esamina `git status` e classifica ogni file non tracciato: da versionare, da
    ignorare (aggiungendo la regola) o dubbio (chiedi). Mai `git add -A` alla cieca;
  - esegui una scansione dei segreti (es. `gitleaks`) sui file in commit;
  - i file binari grandi (soglia da definire, es. 5 MB) vanno in Git LFS o ignorati, su
    conferma dell'utente.
- **File già tracciati che vanno ignorati**: aggiungi la regola e rimuovili dall'indice
  con `git rm --cached`, lasciandoli sul disco. Se è un segreto, avvisa l'utente: resta
  nella storia e va revocato; riscrivere la storia richiede conferma.
- **Verifica**: controlla l'effetto di ogni nuova regola con `git check-ignore -v <file>`
  e `git status --ignored`, e che nessun file della lista *Sempre versionati* risulti
  ignorato.
- **Struttura del file**: sezioni commentate per categoria (segreti, dipendenze, build,
  harness, …), voci in ordine alfabetico dentro ogni sezione e una voce per riga, così
  le modifiche di harness paralleli non vanno in conflitto. Le negazioni (`!…`) vanno in
  fondo alla sezione, perché in `.gitignore` vince l'ultima regola.

### 3. Sicurezza by design

In progettazione la sicurezza ha **sempre la precedenza** su comodità, velocità di
sviluppo e prestazioni. Non si aggiunge dopo: si progetta dall'inizio.

- **Modello delle minacce nel piano**: ogni piano include una sezione di sicurezza,
  proporzionata al progetto, con dati e risorse da proteggere, punti di ingresso,
  confini di fiducia, minacce principali (es. STRIDE) e contromisure. Ogni contromisura
  diventa un task o un criterio di accettazione di un task.
- **Principi da applicare**:
  - privilegio minimo per utenti, servizi, token e processi;
  - negazione di default: tutto è vietato finché non è esplicitamente permesso;
  - configurazioni predefinite sicure, superficie d'attacco minima, difesa in profondità;
  - in caso di errore il sistema si chiude in modo sicuro, senza esporre dettagli interni.
- **Scelte progettuali obbligatorie**:
  - validazione degli input a ogni confine di fiducia; query parametrizzate; nessun
    comando shell composto concatenando input esterni;
  - autenticazione e autorizzazione con librerie consolidate, controllate lato server a
    ogni richiesta; mai crittografia scritta in proprio;
  - segreti mai nel codice né nei log: variabili d'ambiente o secret manager;
  - dati personali e sensibili ridotti al minimo, cifrati in transito e, se sensibili,
    a riposo; log senza segreti né dati personali;
  - dipendenze mantenute, con versioni fissate e controllate per vulnerabilità note;
  - nelle applicazioni che usano LLM o agenti: input esterni trattati come non fidati
    (prompt injection), permessi degli strumenti ridotti al minimo.
- **Riferimenti**: OWASP ASVS e OWASP Top 10 per le applicazioni web, OWASP Top 10 per
  le applicazioni LLM quando pertinente.
- **Modello**: i task che toccano autenticazione, autorizzazione, crittografia, gestione
  dei segreti o dati sensibili sono sempre di complessità massima e usano il tier
  frontier, sia per l'esecuzione sia per la revisione, salvo la delega di esecuzione
  decisa dall'utente (regola 4); la revisione resta frontier.
- **Verifica**: la validazione (regola 5) include analisi statica di sicurezza (SAST),
  scansione delle dipendenze e dei segreti, e test che dimostrano le contromisure del
  modello delle minacce. La revisione finale controlla esplicitamente la sicurezza.
- **Deroghe**: una scelta meno sicura si adotta solo con approvazione esplicita
  dell'utente, ed è registrata nel piano e nell'handoff con motivo, rischio accettato e
  condizioni per rimuoverla.

### 4. Selezione dei modelli

Definisci una politica che assegna il modello in base alla fase e alla complessità:

| Fase                           | Modello                                   |
|--------------------------------|-------------------------------------------|
| Pianificazione e architettura  | tier frontier (il più capace disponibile) |
| Esecuzione dei task            | tier adeguato alla complessità del task   |
| Revisione e validazione finale | tier frontier                             |

- Definisci criteri espliciti di complessità (es. numero di file toccati, rischio,
  ambiguità dei requisiti, impatto su sicurezza/dati) e la soglia per ciascun tier. I
  task sensibili per la sicurezza seguono la regola 3.
- **Delega di esecuzione**: l'utente può decidere, per un harness, che i task di un tier
  si eseguano con un tier inferiore (es. Claude Code: sviluppo dei task frontier con il
  modello standard, Opus solo per progettazione e revisione). La delega sta nella tabella
  dei modelli, lo strumento di coordinamento la applica nella scelta del modello di
  esecuzione; pianificazione, architettura, revisione e merge restano frontier.
- Usa nomi di tier (frontier / standard / veloce) nelle regole e una tabella separata
  tier → modello per ogni harness, così aggiornare i modelli non richiede di riscrivere
  le regole.
- Se un task fallisce la revisione, il primo rifacimento usa lo stesso tier di
  esecuzione e le note della revisione; se fallisce anche la seconda revisione, si
  rifà con il tier superiore. Il numero di bocciature di ogni task sta nell'handoff.
- **Inizializzazione della tabella da parte di ogni harness**: al primo controllo di
  avvio, se la propria riga della tabella tier → modello manca o è vuota, l'harness la
  compila da solo.
  - Solo la propria riga, così harness diversi non vanno in conflitto.
  - Modelli presi dal selettore o dal comando di elenco dei modelli dell'harness, o
    dalla sua documentazione ufficiale; mai dalla sola memoria del modello. Fonte e data
    di verifica registrate nella tabella.
  - Compilare una riga vuota non richiede approvazione; cambiare valori già compilati è
    una revisione (regole 14 e 15). Una riga verificata da più di 30 giorni va
    riverificata.
  - Il controllo di avvio segnala da solo la riga assente, vuota o scaduta.
  - I modelli disponibili dipendono dalla versione dell'harness e dal piano
    dell'account: la tabella li registra, e se il selettore dei modelli non è
    leggibile l'harness ricava le righe da versione e piano con la documentazione
    ufficiale. Un cambio di versione o di piano richiede la riverifica.
- **Modelli a consumo e fallback**: alcuni harness offrono, nello stesso tier, modelli
  inclusi nel piano e modelli a consumo. Per ogni harness e tier la tabella elenca i
  modelli in ordine di fallback: prima gli inclusi, poi quelli a consumo.
  - Quando un modello esaurisce la quota, l'harness passa all'equivalente successivo
    dello stesso tier; il segno di quota esaurita, con l'orario di ripristino, è
    condiviso da tutte le sessioni dello stesso harness sulla macchina.
  - I modelli a consumo si usano solo entro i limiti di spesa dell'utente, e il loro
    uso è annotato nell'handoff.
  - Se tutto il tier è esaurito si attende il ripristino invece di ripiegare: scendere di
    un tier in esecuzione è possibile solo con delega esplicita dell'utente, con
    revisione successiva in tier frontier; pianificazione, revisione, merge e task di
    sicurezza non scendono mai.
  - Ogni fallback è annotato nell'handoff.

### 5. Validazione con strumenti

- Nessun task è concluso senza verifica con strumenti: test, linter, type checker, build,
  ed esecuzione dell'applicazione quando il cambiamento è visibile.
- Se uno strumento manca, installalo **nello scope del progetto** (dipendenze di
  sviluppo, virtualenv, ecc.) e documentalo nel README o nel file di regole di progetto.
- Aggiorna gli strumenti solo quando serve (versione incompatibile o vulnerabile); niente
  aggiornamenti di major version senza conferma.
- Riporta l'esito reale: se un controllo fallisce o viene saltato, dichiaralo.
- La suite completa è a risparmio: slot a `flock`, una sola volta prima del merge (regola 7).

### 6. Testabilità in locale

Tutto deve essere **sempre testabile in locale, velocemente**. Per ogni architettura
enterprise o progetto complesso (microservizi, servizi cloud, code di messaggi, sistemi
esterni) deve esistere una **modalità di test in locale**, prevista dal primo piano e
non aggiunta dopo.

- **Un comando per tutto**: da un clone pulito, un solo comando avvia l'ambiente locale
  e uno esegue i test (es. `make dev`, `make test`, o l'equivalente dello stack).
  I comandi sono documentati nel README e nel file di regole di progetto.
- **Nessuna dipendenza da ambienti condivisi**: i test locali non richiedono accesso a
  sviluppo, collaudo o produzione, né credenziali reali. Ogni dipendenza esterna ha un
  sostituto locale:
  - database, cache e code: container (es. Docker Compose, Testcontainers), con lo
    stesso motore e la stessa versione della produzione;
  - servizi cloud: emulatori ufficiali o consolidati (es. LocalStack, Azurite, emulatori
    Google Cloud/Firebase);
  - servizi di terzi: mock o stub (es. WireMock) e test di contratto (es. Pact);
  - dati: dataset sintetici generati da script, mai copie di dati di produzione.
- **Velocità**: piramide dei test con molti test unitari veloci. Obiettivi da fissare
  per progetto, ad esempio test unitari sotto 1 minuto e suite locale completa sotto
  10 minuti. Deve essere possibile eseguire solo i test interessati da una modifica.
- **Isolamento tra worktree e harness paralleli**: due worktree devono poter eseguire
  ambienti e test locali nello stesso momento senza interferire. Quindi porte
  configurabili o assegnate dinamicamente, nomi di progetto dei container distinti per
  worktree, database o schemi separati, cartelle temporanee proprie.
- **Determinismo**: test ripetibili e senza rete dopo l'installazione delle dipendenze;
  seed casuali fissati, orologio controllato, nessun ordine di esecuzione implicito.
- **Fedeltà**: l'ambiente locale è il più vicino possibile alla produzione; ogni
  differenza (es. un emulatore al posto del servizio reale) è documentata con i limiti
  che comporta.
- **Sicurezza** (regola 3): credenziali locali fittizie, e il profilo locale non può
  essere attivato in una build di produzione.
- **Pianificazione**: un task che introduce una nuova dipendenza esterna include anche il
  suo sostituto locale. Un componente senza modalità di test in locale è un difetto
  bloccante e va risolto prima di procedere.
- **Coerenza con la CI**: la pipeline usa gli stessi comandi della modalità locale, così
  un test che passa in locale passa anche in CI.

### 7. Sub-agent e worktree

- Scomponi i lavori complessi in task indipendenti e affidali a sub-agent, ognuno nel
  proprio **git worktree** e branch dedicato (es. `agent/<harness>/<task-id>`).
- **Ogni sub-agent usa il modello più adatto: minimo consumo, qualità garantita.**
  - Chi pianifica (modello frontier) assegna a ogni task il tier più basso adeguato;
    il tier è una colonna del piano.
  - Default per tipo di lavoro: ricerche, esplorazione e task meccanici → veloce;
    implementazione → standard; piano, architettura, revisione, merge e sicurezza →
    frontier.
  - Ogni sub-agent si lancia indicando esplicitamente il modello del proprio tier,
    preso dalla tabella dei modelli; mai ereditare quello della sessione principale.
  - La qualità è garantita dalla revisione frontier e dai rifacimenti: il primo con lo
    stesso tier e le note della revisione, dal secondo con il tier superiore.
  - Se l'harness non può scegliere il modello per sub-agent, lo dichiara nella tabella
    dei modelli e i task sotto il tier della sessione si eseguono in sequenza con il
    modello della sessione.
  - Tier e modello usati per ogni task sono registrati nell'handoff, così il rispetto
    della regola è verificabile.
- Strategia per ridurre i conflitti:
  - in pianificazione assegna a ogni task un insieme di file/moduli di competenza ed
    evita che due task paralleli tocchino gli stessi file;
  - task piccoli e di breve durata;
  - rebase frequente sul branch principale prima del merge;
  - merge in ordine di dipendenza, un task alla volta, con validazione dopo ogni merge.
- I conflitti di merge li risolve l'agente che fa il merge, con un modello frontier, e
  ripete la validazione. Se la risoluzione cambia la logica di un altro task, segnalalo
  nel file di handoff.
- Rimuovi i worktree e i branch dei task conclusi e integrati.
- Il checkout principale serve solo a merge, piano e handoff: nessun task si lavora lì,
  nemmeno quello eseguito dalla sessione principale senza sub-agent.
  - Economia di risorse (17/12/2026): suite completa con container al massimo in N=3 istanze
    simultanee (slot a `flock`, `scripts/with-slot.sh` per progetto); nei giri di correzione test
    mirati, suite completa una sola volta prima del merge; un sub-agent non tocca container o
    processi altrui (`COMPOSE_PROJECT_NAME` per task) e usa un `--basetemp` nuovo a ogni giro;
    lavoro meccanico a modello veloce; un solo controllo continuo per sessione (intervalli di almeno
    60 s locali e 5 minuti remoti, fermo per gli engine spenti); a fine task rimuove container,
    basetemp e processi avviati.

### 8. Coordinamento tra più harness in parallelo

Assumi sempre che altri harness stiano lavorando sullo stesso progetto, sulla stessa
macchina, nello stesso momento.

- **Registrazione**: all'avvio, l'harness si registra (nome, id sessione, modello, PID,
  branch/worktree, orario di inizio) e aggiorna un *heartbeat* periodico.
- **Verifica presenza**: prima di prendere un task e prima di ogni merge, controlla quali
  altri harness sono attivi e su quali task.
- **Presa in carico dei task**: ogni harness prende **il primo task del piano non ancora
  assegnato e con dipendenze soddisfatte**. La presa in carico deve essere atomica (es.
  sezione critica con `flock`), così due harness non prendono lo stesso task. Non usare
  `mkdir` come lock: nei sandbox degli harness due `mkdir` concorrenti possono riuscire
  entrambi.
- **Lock scaduti**: un lock è scaduto se l'heartbeat è più vecchio di una soglia definita
  (es. 30 minuti) o se il PID registrato non esiste più. I task con lock scaduto tornano
  disponibili; annota la ripresa nell'handoff.
- Registro e lock, che cambiano spesso e non vanno versionati, stanno in una cartella
  condivisa da tutti i worktree: `$(git rev-parse --git-common-dir)/agents/`.
  Piano e handoff, che servono anche in futuro, sono versionati.
- **Merge sul branch principale**: serializzato con un lock dedicato, così due harness
  non fanno merge nello stesso momento.
- **Harness non registrati**: un harness può ignorare le regole (non si registra, lavora
  nel checkout principale, segna i task a mano nel piano). Le regole da sole non bastano:
  - il lock di merge si rifiuta se il checkout principale ha modifiche non committate
    fuori da piano e handoff;
  - `status` e `doctor` segnalano quelle modifiche e i task `in-progress` mai presi
    tramite il coordinamento;
  - un hook pre-commit, installato con l'inizializzazione, rifiuta i commit sul branch
    principale fuori dal lock di merge (salvo piano e handoff, i merge e una deroga
    esplicita dell'utente);
  - chi trova lavoro di un harness non registrato non lo tocca e chiede all'utente.
- **Avvio impossibile**: un harness che non può eseguire i comandi di avvio non modifica
  il progetto e lo segnala all'utente.
- **Ripartenza al ripristino delle quote** (richiesta dell'utente, 2026-12-11): appena un
  engine recupera quota il lavoro riparte subito, e chi fa cosa si ridecide in base alle
  quote disponibili e al risultato atteso. Si preferisce attendere se il risultato non è
  adeguato.
  - Il meccanismo di verifica delle quote conserva lo stato di ogni engine, rileva il
    passaggio da esaurito a disponibile e si attiva al primo istante di ripristino noto.
  - Al ripristino nessuna attesa di frequenza ritarda l'avvio; una sessione che risulta
    viva ma è ferma dall'esaurimento della quota non conta come attiva.
  - La strategia assegna ogni lavoro pronto all'engine adeguato al tier del task, migliore
    in graduatoria e con quota sufficiente; registra assegnazioni, motivi e attese
    nell'handoff e in una notifica.
  - Il demone del relay è sempre attivo: autoavvio al login, riavvio staccato da parte di
    chi lo trova spento.
- **Controllo continuo della sessione di coordinamento** (richiesta dell'utente, 2026-12-17):
  la sessione che coordina non resta mai ferma in attesa passiva e si accorge sempre dei
  ripristini di quota.
  - Prima di chiudere un turno con lavoro in corso ha un controllo attivo (monitor/loop
    dell'harness o, in mancanza, il demone del relay) che la risveglia a ogni cambio di quota,
    fine di sessione o sub-agent e lavoro pronto non assegnato; il controllo scaduto si riarma.
  - Al risveglio verifica stato e strategia e lancia subito il lavoro pronto sull'engine
    adeguato, con al più 3-4 sub-agent paralleli; il lavoro frontier non attende un engine
    senza quota.
  - Il riavvio della sessione ferma lo fa il relay (v2.19.0): ferma da oltre 20 minuti con
    lavoro pronto, quota e riserva rispettata, avvia un'istanza headless senza terminare la
    sessione dell'utente, senza duplicati e con una sola notifica.

### 9. File di piano e di handoff

- **Piano** (`.agents/PLAN.md`): elenco ordinato dei task con id, descrizione, file di
  competenza, dipendenze, stato (`todo` / `in-progress` / `review` / `done`), harness
  assegnato.
- **Handoff** (`.agents/HANDOFF.md`): consente a un altro harness o a una nuova sessione
  di riprendere il lavoro senza perdere contesto. Contiene: stato attuale, decisioni prese
  e perché, problemi aperti, prossimi passi, comandi per verificare.
- Aggiorna l'handoff alla fine di ogni task, prima di ogni passaggio di contesto
  (compattazione, cambio sessione, cambio harness) e prima di fermarti.
- Per evitare conflitti sull'handoff, ogni harness scrive nella propria sezione o in
  modalità append; la sintesi comune la aggiorna solo chi esegue il merge.
- Non mettere file di lavoro in `.agents/rules/`: Antigravity lo legge come regole.

### 10. Skill

- All'inizio di un progetto, quando cambia lo stack e a ogni avvio di sessione, cerca
  nei registri le skill più adatte al progetto e gli **aggiornamenti** di quelle installate.
- Registri da consultare, in ordine di preferenza:
  1. marketplace ufficiali di plugin/skill di ciascun harness;
  2. repository ufficiali dei fornitori (es. `anthropics/skills`);
  3. [skills.sh](https://skills.sh) tramite la CLI `npx skills` (`vercel-labs/skills`),
     che installa le skill su molti harness e mostra numero di installazioni e audit;
  4. aggregatori che indicizzano tutti i `SKILL.md` pubblici su GitHub (es. SkillsMP):
     solo come ricerca, mai per installare senza revisione.
- Prima di installare una skill leggine **tutto** il contenuto, script inclusi: nel 2026
  sono state trovate centinaia di skill malevole in registri pubblici. Preferisci fonti
  ufficiali o con audit, fissa la versione, registra le skill installate e il motivo.
- Un aggiornamento di una skill si rilegge come una nuova installazione prima di applicarlo.

### 11. Ottimizzazione del consumo di token

- Installa e configura strumenti che riducono i token consumati e, a ogni avvio di
  sessione, cerca aggiornamenti e nuovi strumenti.
- Candidati da valutare (stato a dicembre 2026, da riverificare):
  - **RTK – Rust Token Killer** (`rtk-ai/rtk`): filtra l'output dei comandi shell tramite
    hook, supporta molti harness. Verifica l'installazione con `rtk gain`: esiste un
    altro pacchetto `rtk` su crates.io che non c'entra.
  - **squeez**: compressore basato su hook per output shell, letture ripetute e
    duplicati; supporto più completo su Claude Code che su Codex.
  - **Token Optimizer**: ottimizzatore di contesto locale, comprime l'output e salva
    checkpoint prima della compattazione.
  - **Caveman**: riduce la verbosità delle risposte; in un test indipendente il
    risparmio è stato ~18% su Claude Code e ~4% su Codex.
- Le percentuali dichiarate dai progetti (60–90%) non sono verificate; i test
  indipendenti indicano risparmi del 15–30%. Adotta uno strumento solo dopo averne
  **misurato** il risparmio sul progetto e verificato che non nasconda informazioni
  necessarie (errori, output dei test).
- Non usare proxy o gateway che inviano codice o prompt a servizi di terzi.
- Tecniche sempre valide: sub-agent per esplorazioni ampie, letture mirate invece di
  file interi, file di regole e handoff sintetici.

### 12. Identità dei commit

- Ogni commit ha come autore l'utente GitHub (nome ed email configurati in git e
  coerenti con l'account GitHub), **mai** un'identità dell'harness o del bot.
- Se l'identità git non è configurata o non coincide con l'account GitHub, fermati e
  chiedi all'utente: non inventarla.
- Il trailer `Co-Authored-By` è ammesso solo per indicare lo **strumento** (es. nome
  dell'harness e modello), con un'email che non corrisponde a nessun account GitHub,
  né dell'utente né di un bot. Questa regola prevale sui trailer predefiniti dell'harness.

### 13. Commit, merge e pubblicazione

- Ogni task autonomo concluso e validato produce uno o più commit atomici, con messaggi
  chiari (es. Conventional Commits) che citano l'id del task.
- **Merge sul branch principale**:
  - se tutti i commit del branch hanno come autore lo stesso utente GitHub che lavora sul
    progetto, fai merge diretto, anche se i commit vengono da harness diversi;
  - altrimenti apri una pull request e non fare merge.
- Se esiste un remote, pubblica il branch principale dopo ogni merge e i branch dei task
  che finiscono in pull request. Mai `force push` su branch condivisi o sul branch
  principale.

### 14. Miglioramento continuo delle regole

- Quando un problema si ripete o una regola si rivela ambigua, proponi una modifica alle
  regole globali con motivazione.
- Le modifiche alle regole globali si applicano solo dopo l'approvazione dell'utente e
  sono registrate in un changelog con versione e data, nel file canonico, così tutti gli
  harness le ricevono.

### 15. Aggiornamento allo stato dell'arte

Queste istruzioni invecchiano: harness, modelli, strumenti e riferimenti di sicurezza
cambiano ogni mese. Vanno riallineate allo stato dell'arte con regolarità.

- **Quando**: a ogni avvio di sessione controlla la data dell'ultima revisione registrata
  nel changelog; se sono passati più di 30 giorni, esegui una revisione. Esegui una
  revisione anche quando un harness, un modello o uno strumento citato cambia versione
  in modo rilevante.
- **Cosa rivedere**:
  - documentazione e changelog ufficiali di ogni harness: posizione e formato dei file
    di regole, sub-agent, worktree, hook, skill, nuovi harness da supportare;
  - modelli disponibili e tabella tier → modello (regola 4);
  - registri di skill e strumenti di ottimizzazione token (regole 10 e 11);
  - riferimenti di sicurezza (OWASP, avvisi sugli strumenti in uso) (regola 3);
  - strumenti di test, emulatori e scanner (regole 5 e 6);
  - regole superate o mai applicate, da eliminare.
- **Fonti**: preferisci documentazione ufficiale e misure indipendenti alle dichiarazioni
  dei fornitori o ai blog comparativi; per ogni modifica annota le fonti con la data
  di consultazione.
- **Esecuzione**: affida la ricerca a un sub-agent con modello frontier. Il risultato è
  una proposta con differenze, motivazione e fonti.
- **Applicazione**: segue la regola 14, quindi approvazione dell'utente, nuova versione
  (semver: major se cambia un comportamento obbligatorio, minor se si aggiunge una regola,
  patch per correzioni) e voce nel changelog. Poi l'installazione propaga le regole a
  tutti gli harness della macchina.

## Guardrail

- Chiedi conferma prima di: installazioni di sistema o con `sudo`, aggiornamenti di major
  version, operazioni distruttive (reset, cancellazione di branch non propri, riscrittura
  della storia).
- Non toccare worktree, branch o lock di altri harness ancora attivi.
- Le regole non devono contraddire le istruzioni di sistema dell'harness né le regole
  specifiche del progetto, che hanno la precedenza.

## Criteri di accettazione

- Un progetto senza git viene inizializzato correttamente seguendo solo le regole.
- Ogni piano contiene un modello delle minacce, e ogni contromisura è collegata a un
  task o a un criterio di accettazione.
- Una scelta meno sicura compare nel piano solo con l'approvazione dell'utente registrata.
- Da un clone pulito, senza credenziali reali né accesso a ambienti condivisi, un solo
  comando esegue l'intera suite di test in locale entro l'obiettivo di tempo fissato.
- Due worktree eseguono l'ambiente locale e i test nello stesso momento senza conflitti
  di porte, container o dati.
- Dopo un commit, `git status --ignored` non mostra segreti, dipendenze o output di
  build tracciati, e nessun file di regole, piano, handoff o lockfile risulta ignorato.
- Un file `.env` aggiunto al progetto viene ignorato automaticamente; uno già tracciato
  viene rimosso dall'indice e l'utente viene avvisato.
- Due harness avviati insieme sullo stesso piano prendono task diversi e lo registrano.
- Un harness terminato in modo anomalo viene riconosciuto (PID assente o heartbeat
  scaduto) e i suoi task tornano disponibili.
- Un harness interrotto lascia un handoff sufficiente per riprendere il lavoro da
  un'altra sessione.
- I commit prodotti hanno come autore l'utente GitHub e, se presente, un trailer
  `Co-Authored-By` che indica solo lo strumento.
- Il branch di un task con un autore diverso finisce in pull request, non in merge diretto.
- Regole e messaggi di commit sono nella lingua di sistema, o in inglese se non
  determinabile.
- Ogni task chiuso riporta l'esito degli strumenti di validazione.
