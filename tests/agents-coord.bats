#!/usr/bin/env bats
# Test di bin/agents-coord su repository git temporanei.

bats_require_minimum_version 1.5.0

setup() {
	ROOT="$(cd "$BATS_TEST_DIRNAME/.." && pwd)"
	COORD="$ROOT/bin/agents-coord"
	export HOME="$BATS_TEST_TMPDIR/home"
	# tabella dei modelli di prova (la vera è personale e sta fuori dal repository)
	export AGENTS_MODELS_FILE="$BATS_TEST_DIRNAME/fixtures/models.md"
	export AGENTS_RELAY_MODELS="$BATS_TEST_DIRNAME/fixtures/models.md"
	export GIT_CONFIG_NOSYSTEM=1
	unset XDG_STATE_HOME XDG_CONFIG_HOME CLAUDE_CODE_EXECPATH
	mkdir -p "$HOME"
	git config --global user.name "Test User"
	git config --global user.email "test@example.com"
	git config --global init.defaultBranch main

	REPO="$BATS_TEST_TMPDIR/repo"
	git init -q "$REPO"
	cd "$REPO"
	mkdir -p .agents
	cat >.agents/PLAN.md <<'EOF'
| ID | Stato | Dipende da | Tier     | File | Harness | Descrizione |
|----|-------|------------|----------|------|---------|-------------|
| T1 | done  | -          | frontier | a    | -       | fatto       |
| T2 | todo  | T1         | standard | b    | -       | pronto      |
| T3 | todo  | T4         | veloce   | c    | -       | bloccato    |
| T4 | todo  | -          | frontier | d    | -       | pronto      |
EOF
	git add .agents/PLAN.md
	git commit -q -m "chore: piano"
}

state() { printf '%s/agents' "$(git rev-parse --path-format=absolute --git-common-dir)"; }

@test "register restituisce un id e status mostra la sessione attiva" {
	run "$COORD" register claude-code --model opus
	[ "$status" -eq 0 ]
	[[ $output =~ ^claude-code-[0-9]+-[0-9a-f]{6}$ ]]
	run "$COORD" status
	[[ $output == *"attiva"* ]]
	[[ $output == *"modello=opus"* ]]
}

@test "register rifiuta nomi non validi" {
	run "$COORD" register "../evil"
	[ "$status" -eq 2 ]
	run "$COORD" register codex --pid abc
	[ "$status" -eq 2 ]
}

@test "next prende i task in ordine rispettando le dipendenze" {
	a=$("$COORD" register a)
	b=$("$COORD" register b)
	c=$("$COORD" register c)
	run --separate-stderr "$COORD" next "$a"
	[ "$output" = "T2 standard -" ]
	run --separate-stderr "$COORD" next "$b"
	[ "$output" = "T4 frontier -" ]
	run --separate-stderr "$COORD" next "$c"
	[ "$status" -eq 1 ]
	[[ $stderr == *"nessun task disponibile"* ]]
}

@test "next restituisce di nuovo il task già preso dalla stessa sessione" {
	a=$("$COORD" register a)
	"$COORD" next "$a"
	run --separate-stderr "$COORD" next "$a"
	[ "$output" = "T2 standard -" ]
}

@test "claim è esclusivo e idempotente per il proprietario" {
	a=$("$COORD" register a)
	b=$("$COORD" register b)
	run "$COORD" claim "$a" T2
	[ "$status" -eq 0 ]
	run "$COORD" claim "$b" T2
	[ "$status" -eq 1 ]
	[[ $output == *"già preso da $a"* ]]
	run "$COORD" claim "$a" T2
	[ "$status" -eq 0 ]
}

@test "claim concorrenti: un solo vincitore" {
	ids=()
	for i in 1 2 3 4 5 6 7 8; do ids+=("$("$COORD" register "h$i")"); done
	for id in "${ids[@]}"; do
		("$COORD" claim "$id" T2 >/dev/null 2>&1 && echo ok >>"$BATS_TEST_TMPDIR/wins") &
	done
	wait
	[ "$(wc -l <"$BATS_TEST_TMPDIR/wins")" -eq 1 ]
}

@test "un lock con heartbeat scaduto viene ripreso" {
	a=$("$COORD" register a)
	b=$("$COORD" register b)
	"$COORD" claim "$a" T2
	sed -i 's/^heartbeat=.*/heartbeat=0/' "$(state)/sessions/$a"
	run "$COORD" claim "$b" T2
	[ "$status" -eq 0 ]
	[ "$(cat "$(state)/locks/T2")" = "$b" ]
}

@test "un lock di un processo terminato viene ripreso" {
	sleep 0 &
	dead=$!
	wait "$dead"
	a=$("$COORD" register a --pid "$dead")
	b=$("$COORD" register b)
	"$COORD" claim "$a" T2 || true
	run "$COORD" claim "$b" T2
	[ "$status" -eq 0 ]
}

@test "release da parte di chi non possiede il lock fallisce" {
	a=$("$COORD" register a)
	b=$("$COORD" register b)
	"$COORD" claim "$a" T2
	run "$COORD" release "$b" T2
	[ "$status" -eq 2 ]
	run "$COORD" release "$a" T2
	[ "$status" -eq 0 ]
	[ ! -e "$(state)/locks/T2" ]
}

@test "id di task con path traversal rifiutati" {
	a=$("$COORD" register a)
	run "$COORD" claim "$a" "../../x"
	[ "$status" -eq 2 ]
	run "$COORD" claim "$a" "a/b"
	[ "$status" -eq 2 ]
}

@test "unregister rilascia task e lock di merge" {
	a=$("$COORD" register a)
	"$COORD" claim "$a" T2
	"$COORD" merge-lock "$a"
	"$COORD" unregister "$a"
	[ ! -e "$(state)/locks/T2" ]
	[ ! -e "$(state)/merge.lock" ]
	[ ! -f "$(state)/sessions/$a" ]
}

@test "merge-lock è esclusivo" {
	a=$("$COORD" register a)
	b=$("$COORD" register b)
	run "$COORD" merge-lock "$a"
	[ "$status" -eq 0 ]
	run "$COORD" merge-lock "$b"
	[ "$status" -eq 1 ]
	"$COORD" merge-unlock "$a"
	run "$COORD" merge-lock "$b"
	[ "$status" -eq 0 ]
}

@test "gc rimuove sessioni e lock scaduti" {
	a=$("$COORD" register a)
	"$COORD" claim "$a" T2
	sed -i 's/^heartbeat=.*/heartbeat=0/' "$(state)/sessions/$a"
	run "$COORD" gc
	[[ $output == *"rimossa sessione scaduta: $a"* ]]
	[ ! -e "$(state)/locks/T2" ]
}

@test "can-merge: stesso autore -> diretto" {
	git checkout -q -b agent/a/T2
	echo x >b && git add b && git commit -q -m "feat: T2" -m "Co-Authored-By: Claude Code (opus) <claude-code@agents.invalid>"
	git checkout -q main
	run "$COORD" can-merge agent/a/T2
	[ "$status" -eq 0 ]
	[ "$output" = "diretto" ]
}

@test "can-merge: autore diverso -> pull-request" {
	git checkout -q -b agent/b/T4
	echo y >d && git add d && git -c user.email=other@example.com commit -q -m "feat: T4"
	git checkout -q main
	run "$COORD" can-merge agent/b/T4
	[ "$status" -eq 1 ]
	[[ $output == *"pull-request"* ]]
	[[ $output == *"other@example.com"* ]]
}

@test "can-merge segnala Co-Authored-By con email non riservata" {
	git checkout -q -b agent/a/T2
	echo x >b && git add b && git commit -q -m "feat: T2" -m "Co-Authored-By: Bot <bot@example.com>"
	git checkout -q main
	run "$COORD" can-merge agent/a/T2
	[[ $output == *"non conformi alla regola 12"* ]]
}

@test "lo stato è condiviso tra worktree e il piano letto dal worktree principale" {
	git worktree add -q "$BATS_TEST_TMPDIR/wt" -b agent/w/T2
	a=$("$COORD" register a)
	cd "$BATS_TEST_TMPDIR/wt"
	rm -rf .agents
	b=$("$COORD" register b)
	"$COORD" next "$a" >/dev/null 2>&1
	run --separate-stderr "$COORD" next "$b"
	[ "$output" = "T4 frontier -" ]
	cd "$REPO"
	run "$COORD" status
	[[ $output == *"$b"* ]]
}

@test "init crea i file mancanti senza sovrascrivere" {
	run "$COORD" init
	[ "$status" -eq 0 ]
	[[ $output == *"esiste già: .agents/PLAN.md"* ]]
	[[ $output == *"creato: .agents/HANDOFF.md"* ]]
	[[ $output == *"creato: .gitignore"* ]]
	grep -q "T4" .agents/PLAN.md
}

@test "doctor --harness segnala la riga dei modelli da inizializzare" {
	run "$COORD" doctor --harness codex
	[ "$status" -eq 0 ]
	[[ $output == *"modelli di codex: da compilare: INIZIALIZZA"* ]]
	run "$COORD" doctor --harness sconosciuto
	[[ $output == *"modelli di sconosciuto: righe assenti"* ]]
	run "$COORD" doctor --harness claude-code
	[[ $output == *"modelli di claude-code: verificati"* ]]
	run "$COORD" doctor --harness "../x"
	[ "$status" -eq 2 ]
}

models_fixture() {
	export AGENTS_MODELS_FILE="$BATS_TEST_TMPDIR/models.md"
	export XDG_STATE_HOME="$BATS_TEST_TMPDIR/state"
	cat >"$AGENTS_MODELS_FILE" <<'EOF'
| id | Versione | Account | Tier | Modelli | Fonte | Verificato |
|----|----------|---------|------|---------|-------|------------|
| x  | 1.0      | pro     | frontier | `big-a` → `big-b` (consumo) | doc | 2026-12-03 |
| x  | 1.0      | pro     | standard | `mid-a` | doc | 2026-12-03 |
| x  | 1.0      | pro     | veloce   | `small-a` | doc | 2026-12-03 |
EOF
}

@test "model restituisce il primo modello del tier" {
	models_fixture
	run "$COORD" model x frontier
	[ "$status" -eq 0 ]
	[ "$output" = "big-a" ]
}

@test "quota esaurita: fallback sull'equivalente a consumo dello stesso tier" {
	models_fixture
	"$COORD" quota-exhausted x big-a
	run "$COORD" model x frontier
	[ "$status" -eq 0 ]
	[[ ${lines[-1]} == "big-b" ]]
	[[ $output == *"big-b è a consumo"* ]]
}

@test "quota esaurita: fallback sul modello successivo di una lista separata da virgole" {
	models_fixture
	sed -i 's/| `mid-a` |/| `mid-a`, `mid-b` (consumo), `mid-c` |/' "$AGENTS_MODELS_FILE"
	"$COORD" quota-exhausted x mid-a
	run "$COORD" model x standard
	[ "$status" -eq 0 ]
	[[ ${lines[-1]} == "mid-b" ]]
	[[ $output == *"mid-b è a consumo"* ]]
	"$COORD" quota-exhausted x mid-b
	run "$COORD" model x standard
	[ "$output" = "mid-c" ]
}

@test "tier esaurito: niente discesa senza --allow-downgrade" {
	models_fixture
	"$COORD" quota-exhausted x big-a
	"$COORD" quota-exhausted x big-b --until "+2 hours"
	run "$COORD" model x frontier
	[ "$status" -eq 1 ]
	[[ $output == *"attendi il ripristino o chiedi"* ]]
	run "$COORD" model x frontier --allow-downgrade
	[ "$status" -eq 0 ]
	[[ ${lines[-1]} == "mid-a" ]]
	[[ $output == *"va rivisto con tier frontier"* ]]
}

@test "quota ripristinata: scaduta o annullata" {
	models_fixture
	"$COORD" quota-exhausted x big-a --until 1
	run "$COORD" model x frontier
	[ "$output" = "big-a" ]
	"$COORD" quota-exhausted x big-a
	"$COORD" quota-reset x big-a
	run "$COORD" model x frontier
	[ "$output" = "big-a" ]
}

@test "model: righe da compilare, tier o nomi non validi" {
	run "$COORD" model codex frontier
	[ "$status" -eq 2 ]
	[[ $output == *"da compilare"* ]]
	run "$COORD" model claude-code ultra
	[ "$status" -eq 2 ]
	run "$COORD" quota-exhausted claude-code "../x"
	[ "$status" -eq 2 ]
}

@test "doctor --harness-version segnala versione diversa e quote esaurite" {
	models_fixture
	"$COORD" quota-exhausted x big-a
	run "$COORD" doctor --harness x --harness-version 2.0
	[[ $output == *"verificati per la versione 1.0, in uso 2.0: RIVERIFICA"* ]]
	[[ $output == *"quota esaurita: big-a"* ]]
	run "$COORD" doctor --harness x --harness-version 1.0
	[[ $output != *"RIVERIFICA"* ]]
}

@test "next stampa il modello del tier per l'harness della sessione" {
	models_fixture
	a=$("$COORD" register x)
	run --separate-stderr "$COORD" next "$a"
	[ "$output" = "T2 standard mid-a" ]
	"$COORD" quota-exhausted x big-a
	b=$("$COORD" register x)
	run --separate-stderr "$COORD" next "$b"
	[ "$output" = "T4 frontier big-b" ]
	[[ $stderr == *"big-b è a consumo"* ]]
}

@test "next con harness senza righe modelli: modello '-' e motivo" {
	a=$("$COORD" register codex)
	run --separate-stderr "$COORD" next "$a"
	[ "$status" -eq 0 ]
	[ "$output" = "T2 standard -" ]
	[[ $stderr == *"da compilare"* ]]
}

@test "piano senza colonna Tier: tier '-' e avviso" {
	cat >.agents/PLAN.md <<'EOF'
| ID | Stato | Dipende da | File | Harness | Descrizione |
|----|-------|------------|------|---------|-------------|
| T9 | todo  | -          | a    | -       | vecchio formato |
EOF
	a=$("$COORD" register a)
	run --separate-stderr "$COORD" next "$a"
	[ "$output" = "T9 - -" ]
	[[ $stderr == *"tier mancante"* ]]
}

@test "doctor segnala la scelta del modello per sub-agent da compilare" {
	run "$COORD" doctor --harness codex
	[[ $output == *"sub-agent di codex: scelta del modello per sub-agent da compilare"* ]]
	run "$COORD" doctor --harness claude-code
	[[ $output != *"sub-agent di claude-code"* ]]
}

@test "merge-lock rifiuta un checkout principale con modifiche fuori da .agents/" {
	a=$("$COORD" register a)
	echo x >estraneo.txt
	run --separate-stderr "$COORD" merge-lock "$a"
	[ "$status" -eq 1 ]
	[[ $stderr == *"modifiche non committate"* ]]
	[[ $stderr == *"estraneo.txt"* ]]
	[ ! -e "$(state)/merge.lock" ]
}

@test "merge-lock accetta modifiche solo a piano e handoff" {
	a=$("$COORD" register a)
	echo "nota" >>.agents/PLAN.md
	echo "nota" >.agents/HANDOFF.md
	run "$COORD" merge-lock "$a"
	[ "$status" -eq 0 ]
}

@test "status segnala modifiche estranee e task in-progress mai presi" {
	a=$("$COORD" register a)
	sed -i 's/| T2 | todo /| T2 | in-progress /; s/| T4 | todo /| T4 | in-progress /' .agents/PLAN.md
	"$COORD" claim "$a" T4
	echo x >estraneo.txt
	run "$COORD" status
	[[ $output == *"MODIFICHE NON COMMITTATE"* ]]
	[[ $output == *"estraneo.txt"* ]]
	grep -qE '^  T2 +mai preso con agents-coord' <<<"$output"
	! grep -qE '^  T4 +mai preso' <<<"$output"
}

@test "status: task in-progress con sessione scaduta è riprendibile" {
	a=$("$COORD" register a)
	sed -i 's/| T2 | todo /| T2 | in-progress /' .agents/PLAN.md
	"$COORD" claim "$a" T2
	AGENTS_TTL=0 run "$COORD" status
	sleep 1
	AGENTS_TTL=0 run "$COORD" status
	[[ $output == *"T2"*"sessione scaduta: riprendibile"* ]]
	[[ $output == *"Checkout principale:"*"pulito"* ]]
}

@test "init installa l'hook pre-commit senza sovrascrivere un hook estraneo" {
	run "$COORD" init
	[[ $output == *"hook pre-commit: installato"* ]]
	grep -qF "agents-coord:guard" .git/hooks/pre-commit
	run "$COORD" init
	[[ $output == *"già installato"* ]]

	rm .git/hooks/pre-commit
	printf '#!/bin/sh\nexit 0\n' >.git/hooks/pre-commit
	run "$COORD" init
	[[ $output == *"hook non gestito"* ]]
	! grep -qF "agents-coord:guard" .git/hooks/pre-commit
}

@test "hook: commit sul branch principale bloccato senza lock di merge" {
	export PATH="$ROOT/bin:$PATH"
	"$COORD" init >/dev/null
	echo x >codice.txt
	git add codice.txt
	run git commit -q -m "feat: diretto su main"
	[ "$status" -ne 0 ]
	[[ $output == *"rifiutato"* ]]

	AGENTS_COORD_ALLOW_MAIN=1 run git commit -q -m "feat: commit manuale dell'utente"
	[ "$status" -eq 0 ]
}

@test "hook: consentiti piano/handoff, lock di merge attivo e branch dei task" {
	export PATH="$ROOT/bin:$PATH"
	"$COORD" init >/dev/null
	git add .gitignore .agents/HANDOFF.md
	AGENTS_COORD_ALLOW_MAIN=1 git commit -q -m "chore: init"

	echo "nota" >>.agents/PLAN.md
	git add .agents/PLAN.md
	run git commit -q -m "docs: stato del piano"
	[ "$status" -eq 0 ]

	a=$("$COORD" register a)
	"$COORD" merge-lock "$a"
	echo y >codice.txt
	git add codice.txt
	run git commit -q -m "chore: sotto lock di merge"
	[ "$status" -eq 0 ]
	"$COORD" merge-unlock "$a"

	git worktree add -q ../wt -b agent/a/T2
	cd ../wt
	echo z >task.txt
	git add task.txt
	run git commit -q -m "feat(T2): nel worktree"
	[ "$status" -eq 0 ]
}

@test "doctor segnala l'hook del branch principale" {
	run "$COORD" doctor
	[[ $output == *"hook del branch principale: ASSENTE"* ]]
	"$COORD" init >/dev/null
	run "$COORD" doctor
	[[ $output == *"hook del branch principale: installato"* ]]
}

@test "delega di esecuzione: next usa il tier delegato, model resta invariato" {
	cat >"$BATS_TEST_TMPDIR/models.md" <<'EOF'
| id | Versione | Account | Tier     | Modelli | Fonte | Verificato |
|----|----------|---------|----------|---------|-------|------------|
| h  | 1        | piano   | frontier | `big`   | test  | 2026-12-03 |
| h  | 1        | piano   | standard | `mid`   | test  | 2026-12-03 |
| h  | 1        | piano   | veloce   | `small` | test  | 2026-12-03 |

| id | Tier del task | Tier di esecuzione | Decisione | Data       |
|----|---------------|--------------------|-----------|------------|
| h  | frontier      | standard           | utente    | 2026-12-03 |
EOF
	export AGENTS_MODELS_FILE="$BATS_TEST_TMPDIR/models.md"
	run "$COORD" exec-tier h frontier
	[ "$output" = "standard" ]
	run "$COORD" exec-tier h veloce
	[ "$output" = "veloce" ]
	run "$COORD" exec-tier altro frontier
	[ "$output" = "frontier" ]
	run "$COORD" model h frontier
	[ "$output" = "big" ]

	a=$("$COORD" register h)
	run --separate-stderr "$COORD" next "$a"
	[ "$output" = "T2 standard mid" ]
	b=$("$COORD" register h)
	run --separate-stderr "$COORD" next "$b"
	[ "$output" = "T4 frontier mid" ]
	[[ $stderr == *"delega"* ]]
}

@test "2.7: claim --remote è esclusivo tra cloni diversi e release lo libera" {
	git init -q --bare "$BATS_TEST_TMPDIR/remote.git"
	git remote add origin "$BATS_TEST_TMPDIR/remote.git"
	git push -q origin main
	git clone -q "$BATS_TEST_TMPDIR/remote.git" "$BATS_TEST_TMPDIR/altro"
	a=$("$COORD" register claude-code)
	run "$COORD" claim --remote "$a" T2
	[ "$status" -eq 0 ]
	git ls-remote origin refs/claims/T2 | grep -q refs/claims/T2
	cd "$BATS_TEST_TMPDIR/altro"
	b=$("$COORD" register antigravity)
	run "$COORD" claim --remote "$b" T2
	[ "$status" -ne 0 ]
	[[ $output == *"già preso sul remote"* ]]
	# il lock locale del secondo clone non resta preso
	run "$COORD" status
	[[ $output != *"T2"* ]]
	cd "$REPO"
	run "$COORD" release "$a" T2
	[ "$status" -eq 0 ]
	[ -z "$(git ls-remote origin refs/claims/T2)" ]
	cd "$BATS_TEST_TMPDIR/altro"
	run "$COORD" claim --remote "$b" T2
	[ "$status" -eq 0 ]
}

@test "2.7: release non cancella la ref remota di un altro" {
	git init -q --bare "$BATS_TEST_TMPDIR/remote.git"
	git remote add origin "$BATS_TEST_TMPDIR/remote.git"
	git push -q origin main
	a=$("$COORD" register claude-code)
	"$COORD" claim --remote "$a" T2 >/dev/null
	# qualcun altro sostituisce la ref (scenario anomalo): la nostra release non la tocca
	other=$(git commit-tree "$(git hash-object -t tree /dev/null)" -m altro)
	git push -q -f origin "$other:refs/claims/T2"
	run "$COORD" release "$a" T2
	[[ $output == *"non è più la nostra"* ]]
	[ "$(git ls-remote origin refs/claims/T2 | cut -f1)" = "$other" ]
}

@test "doctor controlla il demone del relay (v2.10.0)" {
	run "$COORD" doctor
	[[ $output == *"Relay:"* ]]
	[[ $output == *"demone del relay: non necessario"* ]]
}

@test "doctor segnala i modelli nuovi dei CLI non presenti in tabella" {
	cat >"$BATS_TEST_TMPDIR/agy" <<'EOF'
#!/bin/sh
printf 'claude-opus-9-9-medium\tnuovo\nclaude-opus-1-0-medium\tvecchio\n'
EOF
	printf 'xx claude-sonnet-9-9attaccato claude-sonnet-1-0 claude-opus-4-20250514 yy\n' >"$BATS_TEST_TMPDIR/claude"
	chmod +x "$BATS_TEST_TMPDIR/agy" "$BATS_TEST_TMPDIR/claude"
	AGENTS_AGY_BIN="$BATS_TEST_TMPDIR/agy" AGENTS_CLAUDE_BIN="$BATS_TEST_TMPDIR/claude" \
		run "$COORD" doctor --harness claude-code
	[[ $output == *"nuovi di antigravity"*"claude-opus-9-9"* ]]
	[[ $output == *"nuovi di claude-code"*"claude-sonnet-9-9"* ]]
	[[ $output != *"claude-opus-1-0-medium"* ]]
	[[ $output != *"claude-sonnet-1-0"* ]]
}

@test "next: copilot prende solo i task che il piano gli assegna" {
	a=$("$COORD" register copilot)
	run --separate-stderr "$COORD" next "$a"
	[ "$status" -eq 1 ]
	sed -i '/^| *T4 /s/| *[^|]*|\([^|]*|\)$/| copilot |\1/' .agents/PLAN.md
	run --separate-stderr "$COORD" next "$a"
	[ "$status" -eq 0 ]
	[[ $output == "T4 "* ]]
}

@test "run tiene viva la sessione oltre il TTL, assegna il task e lo restituisce" {
	me=$("$COORD" register claude-code)
	"$COORD" claim "$me" T2
	export AGENTS_TTL=3 AGENTS_RUN_BEAT=1
	"$COORD" heartbeat "$me"
	run "$COORD" run antigravity --model m --task T2 --from "$me" -- \
		bash -c 'sleep 5; "$0" status; echo "id=$AGENTS_SESSION_ID"' "$COORD"
	[ "$status" -eq 0 ]
	[[ $output =~ T2[[:space:]]+antigravity-[^[:space:]]+[[:space:]]+\(attiva\) ]]
	[[ $output == *"id=antigravity-"* ]]
	[ "$(find "$(state)/sessions" -name 'antigravity-*' | wc -l)" -eq 0 ]
	grep -q "$me" "$(state)/locks/T2"
}

@test "run restituisce l'esito del comando e rifiuta un task altrui" {
	run "$COORD" run antigravity -- bash -c 'exit 7'
	[ "$status" -eq 7 ]
	other=$("$COORD" register codex)
	"$COORD" claim "$other" T2
	run "$COORD" run antigravity --task T2 -- true
	[ "$status" -ne 0 ]
	[[ $output == *"task non disponibile"* ]]
}

# --- 2.27.0 ---

@test "marca di quota: dice quando è stata messa e non vale dopo un riavvio" {
	"$COORD" quota-exhausted claude-code m1 --until 4102444800
	run "$COORD" status
	[[ $output == *"Quote segnate esaurite"* && $output == *"segnata il "* ]]
	AGENTS_BOOT_TIME=4000000000 run "$COORD" status
	[[ $output != *"Quote segnate esaurite"* ]]
}

@test "run rifiuta un modello di tier diverso da quello del task, --allow-tier lo consente" {
	# T2 è standard
	model=$(AGENTS_MODELS_FILE="$AGENTS_MODELS_FILE" "$COORD" model claude-code frontier)
	run "$COORD" run claude-code --model "$model" --task T2 -- true
	[ "$status" -eq 2 ]
	[[ $output == *"richiede il tier"* ]]
	run "$COORD" run claude-code --model "$model" --task T2 --allow-tier -- true
	[ "$status" -eq 0 ]
	std=$("$COORD" model claude-code standard)
	run "$COORD" run claude-code --model "$std" --task T2 -- true
	[ "$status" -eq 0 ]
}

@test "next non prende i task rinviati" {
	sed -i 's/^| T2 | todo  |/| T2 | rinviato |/; s/^| T4 | todo  |/| T4 | rinviato |/' .agents/PLAN.md
	a=$("$COORD" register a)
	run "$COORD" next "$a"
	[ "$status" -eq 1 ]
}

@test "merge-unlock rifiuta un PLAN.md svuotato o un HANDOFF.md accorciato" {
	printf '%s\n' 1 2 3 4 5 6 7 8 9 10 >.agents/HANDOFF.md
	git add .agents/HANDOFF.md
	git commit -q -m "docs: handoff"
	a=$("$COORD" register a)
	"$COORD" merge-lock "$a"
	: >.agents/PLAN.md
	echo 1 >.agents/HANDOFF.md
	run "$COORD" merge-unlock "$a"
	[ "$status" -eq 2 ]
	[[ $output == *"PLAN.md ha perso i task: T1"* && $output == *"HANDOFF.md"* ]]
	git checkout -q .agents
	run "$COORD" merge-unlock "$a"
	[ "$status" -eq 0 ]
}

@test "doctor: serve il login di Antigravity e comando negato a Copilot" {
	mkdir -p "$HOME/.local/state/agents-relay" "$(state)/relay"
	echo '{"ts": 1, "data": null, "error": "login"}' >"$HOME/.local/state/agents-relay/usage-agy.json"
	printf 'Denied, no one to approve shell command (rtk)\nChanges    +0 -0\n' >"$(state)/relay/copilot-1.log"
	export AGENTS_RELAY_NO_DAEMON=1
	run "$COORD" doctor
	[[ $output == *"serve il login"* ]]
	[[ $output == *"COPILOT: l'ultima sessione"* ]]
}

@test "run accetta le revisioni legittime, anche viste solo dal PLAN del ramo" {
	std=$("$COORD" model claude-code standard)
	top=$("$COORD" model claude-code frontier)
	fast=$("$COORD" model claude-code veloce)
	# T3 veloce: la revisione è standard, e prima della revisione il messaggio non ripete il tier
	run "$COORD" run claude-code --model "$std" --task T3 -- true
	[ "$status" -eq 2 ]
	[[ $output == *"richiede il tier veloce ma "* ]]
	git checkout -q -b agent/claude-code/T3
	sed -i 's/^| T3 | todo  |/| T3 | review |/' .agents/PLAN.md
	git commit -qam "feat: T3"
	git checkout -q main
	run "$COORD" run claude-code --model "$std" --task T3 -- true
	[ "$status" -eq 0 ]
	run "$COORD" run claude-code --model "$fast" --task T3 -- true
	[ "$status" -eq 0 ]
	# dopo una bocciatura la revisione è frontier
	mkdir -p "$(state)/relay/tasks"
	echo "Bocciature: 1" >"$(state)/relay/tasks/T3.md"
	run "$COORD" run claude-code --model "$top" --task T3 -- true
	[ "$status" -eq 0 ]
}

@test "merge-unlock di chi non possiede il lock non spegne il controllo" {
	a=$("$COORD" register a)
	b=$("$COORD" register b)
	"$COORD" merge-lock "$a"
	run "$COORD" merge-unlock "$b"
	[ "$status" -ne 0 ]
	: >.agents/PLAN.md
	run "$COORD" merge-unlock "$a"
	[ "$status" -eq 2 ]
	[[ $output == *"PLAN.md ha perso i task"* ]]
}

@test "merge-unlock conta solo le righe delle tabelle con intestazione ID" {
	printf '\n| Minaccia | Contromisura |\n|---|---|\n| Spoofing | login | x |\n' >>.agents/PLAN.md
	# righe di task che proseguono dopo del testo, senza ripetere l'intestazione
	printf '\nAltri task\n\n| T9 | todo | - | standard | e | - | in coda |\n' >>.agents/PLAN.md
	git commit -qam "docs: minacce"
	a=$("$COORD" register a)
	"$COORD" merge-lock "$a"
	sed -i 's/Spoofing/Impersonificazione/' .agents/PLAN.md
	run "$COORD" merge-unlock "$a"
	[ "$status" -eq 0 ]
	"$COORD" merge-lock "$a"
	sed -i '/^| T9 /d' .agents/PLAN.md
	run "$COORD" merge-unlock "$a"
	[[ $output == *"PLAN.md ha perso i task: T9"* ]]
}
