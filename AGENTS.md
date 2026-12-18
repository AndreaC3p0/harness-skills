# Regole di progetto: harness-skills

Questo repository contiene le regole globali per gli agenti di sviluppo. Valgono le
regole globali installate; in più:

- Requisiti: `01-req.md`. Regole canoniche: `rules/AGENTS.md`. Ogni regola nuova o
  modificata deve restare coerente con entrambi.
- Le regole sono caricate in ogni sessione di ogni harness: tienile brevi e imperative,
  i dettagli vanno in file letti solo quando servono.
- Una modifica alle regole richiede approvazione dell'utente, versione in `VERSION` e
  voce in `CHANGELOG.md` (regola 14).
- Prima di ogni commit: `make check` (shellcheck, bats, gitleaks).
- Dopo un merge che cambia regole o script: `./install.sh` per propagarli alla macchina.
