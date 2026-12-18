# Piani approvati, da implementare (TODO)

Lavori decisi dall'utente ma non ancora attivi: **non sono regole in vigore**. Un agente non
li applica di sua iniziativa; li propone quando il contesto li rende utili e li realizza solo
su richiesta, con le regole 14 e 15 per le parti che diventano regole.

## TODO-1 · Sorveglianza delle vulnerabilità: CVE, KEV, OWASP

Approvato come piano dall'utente.

**Perché.** La regola 3 chiede la scansione di dipendenze e segreti, ma in pratica scatta solo
in CI o a mano: non c'è una sorveglianza continua, le vulnerabilità sfruttate attivamente non
hanno priorità e le immagini dei container restano fuori. Nessuna skill pubblica verificata
copre il bisogno (ricerca su skills.sh del 2026-12-11: skill KEV con meno di 200 installazioni
e autori non verificati; per OWASP solo liste di controllo, la più credibile
`microsoft/hve-core@owasp-top-10`).

**Cosa.**

1. Controllo periodico nel progetto (per un servizio locale: timer systemd giornaliero):
   - CVE delle dipendenze con lo strumento dello stack (es. `pip-audit`, `npm audit`,
     `osv-scanner`) sui lockfile;
   - CVE delle immagini dei container con Trivy o Grype, versione fissata;
   - incrocio con il catalogo CISA KEV (feed JSON pubblico) e con i punteggi EPSS di FIRST:
     una CVE presente nel KEV è "sfruttata attivamente".
2. Avvisi solo per le novità, deduplicati: KEV urgente; CVE gravi con correzione disponibile
   normali; il resto nel riepilogo periodico. Ogni avviso indica pacchetto, versione
   corretta e dove intervenire.
3. OWASP (Top 10, Top 10 per applicazioni LLM, ASVS come riferimento): non è un feed ma una
   lista di controlli. Tabella versionata nel progetto: voce → contromisura → test che la
   verifica; revisione periodica con modello frontier; regole di sicurezza SAST (es. Semgrep)
   in CI, con le stesse regole in locale.
4. Testabilità (regola 6): feed KEV ed EPSS finti nei test, nessuna rete; la rete serve solo
   al controllo reale.
5. Parte riusabile tra progetti: una skill in questo repository (procedura di revisione OWASP,
   incrocio CVE/KEV/EPSS, formato degli avvisi) e un rimando nella regola 3.

**Vincoli.** Tier frontier (sicurezza). Fonti ufficiali (NVD/OSV, CISA, FIRST, OWASP), annotate
con la data. Nessun dato del progetto inviato ai servizi esterni oltre agli identificativi
pubblici delle CVE.

## TODO-2 · Applicazione automatica dell'ottimizzazione dei token (regola 8)

Deciso dall'utente; la regola è in vigore, queste parti dell'applicazione nel relay no.

1. **Riserva di quota di Claude Code**: `agents-relay` non assegna a Claude Code lavoro di
   routine se questo porta la quota sotto la riserva (20% settimanale, 15% finestra breve;
   configurabili); sotto la riserva solo i casi (a), (b), (c) della protezione.
2. **Conteggio automatico dei fallimenti**: oggi la riga `Fallimenti: <n>` del brief si scrive a mano
   (le bocciature già contano); il relay deve incrementarla quando una sessione di un altro engine
   finisce senza commit sul task.
3. **Esecuzione in parallelo**: il relay lancia i task di Antigravity e di Copilot anche quando la
   palla è a Claude Code (oggi Antigravity lavora solo con la palla: si ottiene con `agents-relay
   yield claude-code`).
4. **Opus via Copilot a pagamento**: oggi Copilot è solo gratuito (OmniRoute) e non prende frontier;
   se il piano includerà Opus si aggiunge la riga in `rules/models.md`.
