# Piano

Stati: `todo`, `in-progress`, `review`, `done`. Dipendenze: id separati da virgola, o
`-`. Tier: `frontier`, `standard` o `veloce`, il più basso adeguato al task (regola 4).
Ogni task dichiara i file di competenza: due task paralleli non toccano gli stessi
file. La presa in carico avviene solo con `agents-coord next <id>`.

| ID   | Stato | Dipende da | Tier     | File di competenza | Harness | Descrizione |
|------|-------|------------|----------|--------------------|---------|-------------|
| T001 | todo  | -          | standard | -                  | -       | Primo task  |

## Sicurezza (modello delle minacce)

- Risorse da proteggere:
- Punti di ingresso e confini di fiducia:
- Minacce principali (STRIDE):
- Contromisure → task o criterio di accettazione:

## Testabilità in locale

- Comando ambiente locale:
- Comando test:
- Sostituti locali delle dipendenze esterne:
- Obiettivi di tempo:
