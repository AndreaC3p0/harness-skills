#!/usr/bin/env bats
# Test di bin/agents-relay: repository git temporanei, HOME temporanea, finti
# agy, claude, systemd-run, systemctl e notify-send nel PATH, transcript finti.

bats_require_minimum_version 1.5.0

setup() {
	ROOT="$(cd "$BATS_TEST_DIRNAME/.." && pwd)"
	RELAY="$ROOT/bin/agents-relay"
	export PYTHONDONTWRITEBYTECODE=1
	export HOME="$BATS_TEST_TMPDIR/home"
	# tabella dei modelli di prova (la vera è personale e sta fuori dal repository)
	export AGENTS_MODELS_FILE="$BATS_TEST_DIRNAME/fixtures/models.md"
	export AGENTS_RELAY_MODELS="$BATS_TEST_DIRNAME/fixtures/models.md"
	export GIT_CONFIG_NOSYSTEM=1
	unset XDG_STATE_HOME XDG_CONFIG_HOME CLAUDE_CONFIG_DIR
	export AGENTS_RELAY_AGY_CACHE_TTL=0
	export AGENTS_RELAY_NO_PROC_SCAN=1
	export AGENTS_RELAY_ENV_KEEP=CALLS,FAKE_AGY,FAKE_GH
	unset INVOCATION_ID
	mkdir -p "$HOME"
	git config --global user.name "Test User"
	git config --global user.email "test@example.com"
	git config --global init.defaultBranch main

	FAKE="$BATS_TEST_TMPDIR/fakebin"
	export CALLS="$BATS_TEST_TMPDIR/calls"
	mkdir -p "$FAKE" "$CALLS"
	export FAKE_AGY="$BATS_TEST_TMPDIR/agy.json"
	cat >"$FAKE/agy" <<'EOS'
#!/bin/bash
if [ "$1" = "-p" ]; then echo "$*" >>"$CALLS/agy"; exit 0; fi
[ -f "$FAKE_AGY" ] && cat "$FAKE_AGY" || exit 1
EOS
	export FAKE_GH="$BATS_TEST_TMPDIR/gh.json"
	cat >"$FAKE/gh" <<'EOS'
#!/bin/bash
[ -f "$FAKE_GH" ] && cat "$FAKE_GH" || exit 1
EOS
	cat >"$FAKE/copilot" <<'EOS'
#!/bin/bash
printf '%s\n' "$*" >>"$CALLS/copilot"
printf 'key=%s gh=%s home=%s\n' "${COPILOT_PROVIDER_API_KEY:+si}" "${GH_TOKEN:+si}" "$COPILOT_HOME" >>"$CALLS/copilot-env"
env | cut -d= -f1 >"$CALLS/copilot-envnames"
[ -f "$CALLS/copilot-out" ] && cat "$CALLS/copilot-out"
EOS
	cat >"$FAKE/bwrap" <<'EOS'
#!/bin/bash
printf '%s\n' "$*" >>"$CALLS/bwrap"
while [ "$1" != "--" ]; do shift; done
shift
exec "$@"
EOS
	cat >"$FAKE/claude" <<'EOS'
#!/bin/bash
exit 0
EOS
	# v2.10.0: setsid finto, i test non avviano mai un demone vero
	cat >"$FAKE/setsid" <<'EOS'
#!/bin/bash
printf '%s inv=%s\n' "$*" "${INVOCATION_ID:-}" >>"$CALLS/setsid"
env | cut -d= -f1 >"$CALLS/setsid-envnames"
EOS
	for c in systemd-run notify-send; do
		cat >"$FAKE/$c" <<EOS
#!/bin/bash
printf '%s\n' "\$*" >>"$CALLS/$c"
EOS
	done
	cat >"$FAKE/systemctl" <<EOS
#!/bin/bash
printf '%s\n' "\$*" >>"$CALLS/systemctl"
case "\$*" in *is-active*) [ -f "$CALLS/active" ] && exit 0 || exit 3 ;; esac
exit 0
EOS
	chmod +x "$FAKE"/*
	export PATH="$FAKE:$PATH"

	REPO="$BATS_TEST_TMPDIR/repo"
	git init -q "$REPO"
	cd "$REPO"
	mkdir -p .agents
	plan "| T1 | in-progress | -  | standard | a | claude-code | Primo task |
| T2 | todo        | T1 | standard | b | -           | Secondo |"
	printf '# Handoff\n' >.agents/HANDOFF.md
	git add .agents
	git commit -q -m "chore: piano"
	"$RELAY" enable >/dev/null
	COMMON="$(git rev-parse --path-format=absolute --git-common-dir)"
	RDIR="$COMMON/agents/relay"
	GS="$HOME/.local/state/agents-relay"
}

plan() {
	{
		echo "| ID | Stato | Dipende da | Tier | File | Harness | Descrizione |"
		echo "|----|-------|------------|------|------|---------|-------------|"
		echo "$1"
	} >"$REPO/.agents/PLAN.md"
}

agy() { # agy <remaining>
	cat >"$FAKE_AGY" <<EOF
{"command":{"data":{"groups":[{"name":"Gemini Models","buckets":[
 {"id":"gemini-5h","window":"5h","remaining_fraction":$1,"reset_time":"2030-01-01T00:00:00Z"},
 {"id":"gemini-weekly","window":"weekly","remaining_fraction":0.9,"reset_time":"2030-01-02T00:00:00Z"}]},
 {"name":"Altri","buckets":[{"id":"x","window":"5h","remaining_fraction":0.01,"reset_time":"2030-01-01T00:00:00Z"}]}]}}}
EOF
}

usage() { # usage <pct5> [seconds-to-reset] [pct7]
	local n
	n=$(date +%s)
	echo "{\"rate_limits\":{\"five_hour\":{\"used_percentage\":$1,\"resets_at\":$((n + ${2:-3600}))},\"seven_day\":{\"used_percentage\":${3:-10},\"resets_at\":$((n + 259200))}}}" |
		"$RELAY" statusline >/dev/null
}

# finto claude per /usage: conta le invocazioni, stampa il JSON di $CALLS/usage-out
cliusage() { # cliusage <testo con righe di uso>
	cat >"$CALLS/claude-usage" <<'EOS'
#!/bin/bash
echo "$* | $PWD" >>"$CALLS/claude-n"
[ -f "$CALLS/claude-fail" ] && exit 1
python3 -c 'import json,sys; print(json.dumps({"type":"result","result":sys.stdin.read()}))' <"$CALLS/usage-out"
EOS
	chmod +x "$CALLS/claude-usage"
	export CALLS AGENTS_RELAY_CLAUDE="$CALLS/claude-usage"
	printf '%b' "$1" >"$CALLS/usage-out"
}

cli_text() { # cli_text <pct5> <pct7>
	local r5 r7
	r5=$(TZ=UTC date -d "+2 hours" +'%b %-d, %-I:%M%P')
	r7=$(TZ=UTC date -d "+3 days" +'%b %-d, %-I%P')
	cliusage "Current session: $1% used \xc2\xb7 resets $r5 (UTC)\nCurrent week (all models): $2% used \xc2\xb7 resets $r7 (UTC)\n"
}

pyusage() { # pyusage <testo> <riferimento ISO>
	python3 - "$RELAY" "$1" "$2" <<'EOS'
import sys, json, importlib.machinery, importlib.util
from datetime import datetime
l = importlib.machinery.SourceFileLoader("ar", sys.argv[1])
m = importlib.util.module_from_spec(importlib.util.spec_from_loader("ar", l))
l.exec_module(m)
u = m.parse_usage_text(sys.argv[2], datetime.fromisoformat(sys.argv[3]).timestamp())
print(json.dumps({k: (None if v is None else round(v, 1)) for k, v in u.items()}, sort_keys=True))
EOS
}

# transcript con un errore di limite: exhausted (ripristino tra 2 h) o expired (passato)
transcript() { # transcript exhausted|expired
	local d="$HOME/.claude/projects/proj" reset_at err_at
	mkdir -p "$d/sess/subagents"
	if [ "$1" = exhausted ]; then
		err_at=$(date -u -d "-10 minutes" +%Y-%m-%dT%H:%M:%SZ)
		reset_at=$(date -u -d "+2 hours" +%-I:%M%P)
	else
		err_at=$(date -u -d "-3 hours" +%Y-%m-%dT%H:%M:%SZ)
		reset_at=$(date -u -d "-2 hours" +%-I:%M%P)
	fi
	{
		echo '{"type":"user","message":{"content":"ciao"}}'
		printf '{"type":"assistant","timestamp":"%s","isApiErrorMessage":true,"message":{"content":[{"type":"text","text":"You'"'"'ve hit your 5-hour limit \xc2\xb7 resets %s (UTC)"}]}}\n' "$err_at" "$reset_at"
	} >"$d/sess/subagents/agent-1.jsonl"
}

session() { # session <id> <age-seconds>
	mkdir -p "$COMMON/agents/sessions"
	printf 'harness=claude-code\nmodel=-\npid=-\nstarted=1\nheartbeat=%s\n' "$(($(date +%s) - $2))" >"$COMMON/agents/sessions/$1"
}

set_state() { # set_state <json>
	mkdir -p "$RDIR"
	echo "$1" >"$RDIR/state.json"
}

state_get() { python3 -c "import json;print(json.load(open('$RDIR/state.json')).get('$1'))"; }

pyreset() { # pyreset <testo> <riferimento ISO>
	python3 - "$RELAY" "$1" "$2" <<'EOS'
import sys, importlib.machinery, importlib.util
from datetime import datetime, timezone
l = importlib.machinery.SourceFileLoader("ar", sys.argv[1])
m = importlib.util.module_from_spec(importlib.util.spec_from_loader("ar", l))
l.exec_module(m)
r = m.parse_reset(sys.argv[2], datetime.fromisoformat(sys.argv[3]).timestamp())
print("none" if r is None else datetime.fromtimestamp(r, timezone.utc).strftime("%Y-%m-%dT%H:%MZ"))
EOS
}

# --- parsing del ripristino ---------------------------------------------------

@test "parse_reset: 2:50am (Europe/Rome) attraverso la mezzanotte" {
	run pyreset "You've hit your 5-hour limit · resets 2:50am (Europe/Rome)" "2026-12-04T22:30:00+00:00"
	[ "$output" = "2026-12-05T01:50Z" ]
	run pyreset "resets 2:50am (Europe/Rome)" "2026-12-04T00:10:00+00:00"
	[ "$output" = "2026-12-04T01:50Z" ]
}

@test "parse_reset: 2pm, data esplicita e formato sconosciuto" {
	TZ=UTC run pyreset "resets 2pm" "2026-12-04T10:00:00+00:00"
	[ "$output" = "2026-12-04T14:00Z" ]
	TZ=UTC run pyreset "resets 2pm" "2026-12-04T15:00:00+00:00"
	[ "$output" = "2026-12-05T14:00Z" ]
	run pyreset "resets Dec 5, 3pm (UTC)" "2026-12-04T15:00:00+00:00"
	[ "$output" = "2026-12-05T15:00Z" ]
	run pyreset "resets tomorrow sometime" "2026-12-04T15:00:00+00:00"
	[ "$output" = "none" ]
}

# --- uso di Claude da `claude -p /usage` -----------------------------------------

@test "usage cli: parsing delle righe, con varianti senza minuti, senza data e decimali" {
	run pyusage "Current session: 35% used · resets Dec 4, 11:19am (UTC)
Current week (all models): 31% used · resets Dec 9, 4:59pm (UTC)
Current week (Opus): 90% used · resets Dec 9, 4:59pm (UTC)" "2026-12-04T08:00:00+00:00"
	[ "$output" = '{"reset5": 1796383140.0, "reset7": 1796835540.0, "used5": 35.0, "used7": 31.0}' ]
	run pyusage "Current session: 12.5% used · resets 2:50am (UTC)
Current week (all models): 7% used · resets Dec 9, 11am (UTC)" "2026-12-04T22:00:00+00:00"
	[[ "$output" == *'"used5": 12.5'* ]]
	[[ "$output" == *'"reset5": 1796439000.0'* ]]
	[[ "$output" == *'"reset7": 1796814000.0'* ]]
	run pyusage "niente di utile" "2026-12-04T22:00:00+00:00"
	[ "$output" = '{"reset5": null, "reset7": null, "used5": null, "used7": null}' ]
}

@test "usage cli: cache rispettata, cwd privato, argomenti attesi" {
	agy 0.8
	cli_text 40 20
	"$RELAY" tick
	"$RELAY" tick
	[ "$(wc -l <"$CALLS/claude-n")" = 1 ]
	grep -q -- "-p /usage --output-format json --no-session-persistence | $GS/cli-cwd" "$CALLS/claude-n"
	[ "$(stat -c %a "$GS/cli-cwd")" = 700 ]
	[ "$(python3 -c "import json;print(json.load(open('$GS/usage-claude-cli.json'))['used5'])")" = 40.0 ]
	run "$RELAY" status
	[[ "$output" == *"5h 40%, 7d 20%"* ]]
	[[ "$output" == *"Fonte uso:     cli"* ]]
}

@test "usage cli: errore, stato sconosciuto e nuovo tentativo dopo 60 s" {
	agy 0.8
	cli_text 40 20
	touch "$CALLS/claude-fail"
	"$RELAY" tick
	run "$RELAY" status
	[[ "$output" == *"5h sconosciuto"* ]]
	"$RELAY" tick
	[ "$(wc -l <"$CALLS/claude-n")" = 1 ]
	python3 - "$GS/usage-claude-cli.json" <<'EOS'
import json, sys
j = json.load(open(sys.argv[1])); j["ts"] -= 61; json.dump(j, open(sys.argv[1], "w"))
EOS
	rm "$CALLS/claude-fail"
	"$RELAY" tick
	[ "$(wc -l <"$CALLS/claude-n")" = 2 ]
	run "$RELAY" status
	[[ "$output" == *"5h 40%"* ]]
}

@test "usage cli: 87% con Antigravity ok e lavoro presente imposta yield_requested_at" {
	agy 0.8
	cli_text 87 20
	session s 10
	"$RELAY" tick
	[ "$(state_get yield_requested_at)" != "None" ]
}

@test "usage cli: la status line fresca e' preferita al CLI" {
	agy 0.8
	cli_text 87 20
	usage 30
	"$RELAY" tick
	[ ! -f "$CALLS/claude-n" ]
	[ "$(state_get yield_requested_at)" = "None" ]
	run "$RELAY" status
	[[ "$output" == *"Fonte uso:     status line"* ]]
}

@test "usage cli: l'hook non invoca mai claude" {
	cli_text 87 20
	set_state '{"holder":"claude-code","yield_requested_at":1}'
	hook one >/dev/null
	[ ! -f "$CALLS/claude-n" ]
}

# --- status line ---------------------------------------------------------------

@test "statusline: salva lo stato in modo atomico e stampa una riga breve" {
	n=$(date +%s)
	run bash -c "echo '{\"session_id\":\"s\",\"rate_limits\":{\"five_hour\":{\"used_percentage\":42.4,\"resets_at\":$((n + 100))},\"seven_day\":{\"used_percentage\":10}}}' | '$RELAY' statusline"
	[ "$status" -eq 0 ]
	[ "$output" = "5h 42% · 7d 10%" ]
	[ "$(python3 -c "import json;d=json.load(open('$GS/usage-claude-code.json'));print(d['data']['rate_limits']['five_hour']['used_percentage'], d['ts']>0)")" = "42.4 True" ]
	[ "$(stat -c %a "$GS/usage-claude-code.json")" = "600" ]
	[ "$(stat -c %a "$GS")" = "700" ]
	[ -z "$(ls -A "$GS" | grep '^\.tmp' || true)" ]
}

@test "statusline: senza rate_limits o con input rotto non stampa e non sovrascrive" {
	usage 50
	run bash -c "echo '{\"session_id\":\"s\"}' | '$RELAY' statusline"
	[ "$status" -eq 0 ] && [ -z "$output" ]
	run bash -c "echo 'non json' | '$RELAY' statusline"
	[ "$status" -eq 0 ] && [ -z "$output" ]
	grep -q '"used_percentage": 50' "$GS/usage-claude-code.json"
}

@test "statusline: resets_at in formato ISO" {
	echo '{"rate_limits":{"five_hour":{"used_percentage":90,"resets_at":"2099-01-01T00:00:00Z"}}}' | "$RELAY" statusline >/dev/null
	run "$RELAY" status --json
	[[ $output == *'"claude_used_5h": 90.0'* ]]
}

# --- hook ----------------------------------------------------------------------

hook() { # hook <session> [cwd]
	printf '{"cwd":"%s","session_id":"%s"}' "${2:-$REPO}" "$1" | "$RELAY" hook
}

@test "hook: silenzioso senza richiesta di cessione, con relay non attivo o input rotto" {
	run hook s1
	[ "$status" -eq 0 ] && [ -z "$output" ]
	run bash -c "echo '{rotto' | '$RELAY' hook"
	[ "$status" -eq 0 ] && [ -z "$output" ]
	run bash -c "'$RELAY' hook </dev/null"
	[ "$status" -eq 0 ] && [ -z "$output" ]
	run bash -c "echo '{\"cwd\":\"/nonesiste\",\"session_id\":\"s\"}' | '$RELAY' hook"
	[ "$status" -eq 0 ] && [ -z "$output" ]
	set_state '{"holder":"claude-code","yield_requested_at":1}'
	"$RELAY" disable >/dev/null
	run hook s1
	[ "$status" -eq 0 ] && [ -z "$output" ]
}

@test "hook: con yield_requested stampa il messaggio, al massimo ogni 10 minuti per sessione" {
	usage 88 3600
	set_state '{"holder":"claude-code","yield_requested_at":1}'
	run hook s1
	[ "$status" -eq 0 ]
	[ "$(echo "$output" | python3 -c "import json,sys;print(json.load(sys.stdin)['hookSpecificOutput']['hookEventName'])")" = "PostToolUse" ]
	[[ $output == *"88%"* ]]
	[[ $output == *"agents-relay yield claude-code"* ]]
	[[ $output == *"agents-relay brief"* ]]
	run hook s1
	[ -z "$output" ]
	run hook s2
	[[ $output == *"additionalContext"* ]]
	git worktree add -q "$BATS_TEST_TMPDIR/wt" -b agent/claude-code/T1
	run hook s3 "$BATS_TEST_TMPDIR/wt"
	[[ $output == *"additionalContext"* ]]
}

@test "hook: esce in meno di 200 ms" {
	set_state '{"holder":"claude-code","yield_requested_at":1}'
	hook warm >/dev/null
	s=$(date +%s%N)
	hook fresh >/dev/null
	e=$(date +%s%N)
	[ $(((e - s) / 1000000)) -lt 200 ]
}

# --- passaggio ad Antigravity -----------------------------------------------------

@test "tick: Claude esaurito e Antigravity disponibile: passaggio con brief, commit dei soli due file" {
	transcript exhausted
	agy 0.8
	git worktree add -q "$BATS_TEST_TMPDIR/wt" -b agent/claude-code/T1
	printf 'Resta da fare: la validazione degli input.\nRevisione: rifare i test.\n' | "$RELAY" brief T1 - >/dev/null
	echo x >altro.txt
	run "$RELAY" tick
	[ "$status" -eq 0 ]
	grep -q '^| T1 .*| antigravity ' .agents/PLAN.md
	grep -q "### Passaggio ad Antigravity" .agents/HANDOFF.md
	grep -q "Resta da fare: la validazione degli input" .agents/HANDOFF.md
	grep -q "$BATS_TEST_TMPDIR/wt" .agents/HANDOFF.md
	grep -q "agent/claude-code/T1" .agents/HANDOFF.md
	grep -q "non solo rieseguire i controlli" .agents/HANDOFF.md
	grep -q "agent/antigravity/<task>" .agents/HANDOFF.md
	[ "$(state_get holder)" = "antigravity" ]
	[ "$(git log -1 --format=%s)" = "chore(relay): passaggio ad Antigravity" ]
	[ "$(git log -1 --format=%an)" = "Test User" ]
	git log -1 --format=%B | grep -qx "Co-Authored-By: agents-relay <agents-relay@agents.invalid>"
	[ "$(git show --name-only --format= HEAD | sort | tr '\n' ' ')" = ".agents/HANDOFF.md .agents/PLAN.md " ]
	[ "$(git status --porcelain)" = "?? altro.txt" ]
	[ -s "$CALLS/notify-send" ]
	[ -s "$RDIR/log" ]
}

@test "tick: senza brief il passaggio rimanda a git log, git status e al piano" {
	transcript exhausted
	agy 0.8
	"$RELAY" tick
	grep -q 'Nessun brief: leggi `git log`, `git status` e la riga del piano' .agents/HANDOFF.md
}

@test "tick: nessun passaggio se Antigravity e' low o non risponde; notifica una sola volta" {
	transcript exhausted
	agy 0.05
	"$RELAY" tick
	"$RELAY" tick
	[ "$(state_get holder)" = "claude-code" ]
	grep -q '^| T1 .*| claude-code ' .agents/PLAN.md
	[ -z "$(git status --porcelain)" ]
	[ "$(wc -l <"$CALLS/notify-send")" -eq 1 ]
	grep -q "nessun engine puo' proseguire" "$RDIR/log"
	rm -f "$FAKE_AGY"
	"$RELAY" tick
	[ "$(state_get holder)" = "claude-code" ]
}

@test "tick: nessuna sessione viva, quota disponibile: risveglio di Claude, niente passaggio" {
	agy 0.8
	set_state "{\"holder\":\"claude-code\",\"since\":1}"
	session old 3000
	"$RELAY" tick
	[ "$(state_get holder)" = "claude-code" ]
	[ -s "$CALLS/systemd-run" ]
	! grep -q "nessuna sessione claude-code attiva" .agents/HANDOFF.md
}

@test "tick: nessuna sessione viva e risveglio senza esito da oltre stale_minutes: passaggio" {
	agy 0.8
	set_state "{\"holder\":\"claude-code\",\"since\":1,\"last_wake\":$(($(date +%s) - 2900))}"
	session old 3000
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
	grep -q "nessuna sessione claude-code attiva" .agents/HANDOFF.md
}

@test "tick: nessuna sessione viva con risveglio disattivato: passaggio" {
	agy 0.8
	sed -i 's/^wake_claude=1/wake_claude=0/' "$RDIR/config"
	set_state "{\"holder\":\"claude-code\",\"since\":1}"
	session old 2000
	"$RELAY" tick
	[ "$(state_get holder)" = "claude-code" ]
	session old 3000
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
}

@test "tick: niente rimbalzo tra inattivita' e quota ripristinata (regressione v2.1.1)" {
	agy 0.8
	usage 5
	sed -i 's/^wake_claude=1/wake_claude=0/' "$RDIR/config"
	set_state "{\"holder\":\"claude-code\",\"since\":1}"
	session old 9000
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
	# appena passata: la quota di Claude e' ripristinata ma il ritorno aspetta MIN_DWELL
	for _ in 1 2 3; do "$RELAY" tick; done
	[ "$(state_get holder)" = "antigravity" ]
	[ "$(git log --oneline --grep='chore(relay)' | wc -l)" -eq 1 ]
}

@test "handoff: una sezione del relay in coda viene sostituita, non accumulata" {
	agy 0.8
	sed -i 's/^wake_claude=1/wake_claude=0/' "$RDIR/config"
	for i in 1 2 3; do
		plan "| T1 | in-progress | -  | standard | a | claude-code | Primo task |"
		set_state "{\"holder\":\"claude-code\",\"since\":1}"
		session old 9000
		"$RELAY" tick
		[ "$(state_get holder)" = "antigravity" ]
	done
	[ "$(grep -c '^### Passaggio ad Antigravity' .agents/HANDOFF.md)" -eq 1 ]
	printf '\n### antigravity · nota\n\nlavoro fatto\n' >>.agents/HANDOFF.md
	plan "| T1 | in-progress | -  | standard | a | claude-code | Primo task |"
	git commit -qam "chore: nota"
	set_state "{\"holder\":\"claude-code\",\"since\":1}"
	"$RELAY" tick
	[ "$(grep -c '^### Passaggio ad Antigravity' .agents/HANDOFF.md)" -eq 2 ]
	grep -q "lavoro fatto" .agents/HANDOFF.md
}

@test "risveglio: anche senza un ritorno, se Claude ha la palla da oltre 10 minuti" {
	set_state "{\"holder\":\"claude-code\",\"since\":$(($(date +%s) - 700))}"
	"$RELAY" tick
	[ -s "$CALLS/systemd-run" ]
}

@test "tick: uso oltre la soglia imposta yield_requested senza passare la palla" {
	agy 0.8
	usage 90
	session s 10
	"$RELAY" tick
	[ "$(state_get holder)" = "claude-code" ]
	[ "$(state_get yield_requested_at)" != "None" ]
	usage 30
	"$RELAY" tick
	[ "$(state_get yield_requested_at)" = "None" ]
}

@test "yield claude-code: passaggio immediato, rifiutato se Antigravity e' low" {
	agy 0.05
	run "$RELAY" yield claude-code
	[ "$status" -eq 1 ]
	[ ! -f "$RDIR/state.json" ]
	agy 0.8
	run "$RELAY" yield claude-code
	[ "$status" -eq 0 ]
	[ "$(state_get holder)" = "antigravity" ]
	grep -q '^| T1 .*| antigravity ' .agents/PLAN.md
}

@test "--dry-run non modifica nulla" {
	transcript exhausted
	agy 0.8
	before=$(git rev-parse HEAD)
	run "$RELAY" tick --dry-run
	[ "$status" -eq 0 ]
	[[ $output == *"[dry-run] passaggio ad Antigravity"* ]]
	[ "$(git rev-parse HEAD)" = "$before" ]
	[ -z "$(git status --porcelain)" ]
	[ ! -f "$RDIR/state.json" ]
	[ ! -e "$CALLS/notify-send" ]
}

# --- ritorno a Claude ---------------------------------------------------------------

agy_state() {
	plan "| T1 | in-progress | -  | standard | a | antigravity | Primo task |
| T3 | review      | -  | standard | c | antigravity | Terzo |"
	git commit -q -am "chore: piano ad antigravity"
	set_state "{\"holder\":\"antigravity\",\"since\":$(($(date +%s) - 3600))}"
	echo "- nota di Antigravity" >>.agents/HANDOFF.md
}

@test "tick: ritorno a Claude a quota ripristinata, con commit dello stato lasciato da Antigravity" {
	agy_state
	transcript expired
	usage 10
	agy 0.5
	run "$RELAY" tick
	[ "$status" -eq 0 ]
	[ "$(state_get holder)" = "claude-code" ]
	[ "$(state_get handback_at)" != "None" ]
	git log --format=%s | grep -qx "chore(relay): stato lasciato da Antigravity"
	git log --format=%s | grep -qx "chore(relay): ritorno a Claude Code"
	grep -q '^| T1 .*| claude-code ' .agents/PLAN.md
	grep -q '^| T3 .*| antigravity ' .agents/PLAN.md
	grep -q "### Ritorno a Claude Code" .agents/HANDOFF.md
	sed -n '/### Ritorno a Claude Code/,$p' .agents/HANDOFF.md | grep -q "T3"
	grep -q "fermati e committa il lavoro in corso (WIP)" .agents/HANDOFF.md
	[ -z "$(git status --porcelain)" ]
	[ "$(git show --name-only --format= HEAD~1 | tr '\n' ' ')" = ".agents/HANDOFF.md " ]
}

@test "tick: la palla resta ad Antigravity finche' Claude non e' ripristinato" {
	agy_state
	usage 90
	agy 0.9 # copre M con le unita' di Antigravity (56%)
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
	usage 70
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
	transcript exhausted
	usage 10
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
}

@test "tick: ritorno a Claude se Antigravity e' low e Claude e' disponibile" {
	agy_state
	usage 70
	agy 0.05
	"$RELAY" tick
	[ "$(state_get holder)" = "claude-code" ]
	grep -q "Antigravity non puo' proseguire" "$RDIR/log"
}

@test "tick: nessuno dei due disponibile, la palla resta (notifica unica)" {
	agy_state
	usage 95
	agy 0.05
	"$RELAY" tick
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
	[ "$(wc -l <"$CALLS/notify-send")" -eq 1 ]
}

@test "tick: il ritorno non committa nulla se ci sono modifiche estranee" {
	agy_state
	transcript expired
	usage 10
	echo x >altro.txt
	before=$(git rev-parse HEAD)
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
	[ "$(git rev-parse HEAD)" = "$before" ]
	grep -q "modifiche estranee" "$RDIR/log"
	grep -q '^| T1 .*| antigravity ' .agents/PLAN.md
	[ -s "$CALLS/notify-send" ]
}

@test "commit rifiutato dal hook di pre-commit: log e notifica, file lasciati modificati" {
	printf '#!/bin/sh\nexit 1\n' >"$COMMON/hooks/pre-commit"
	chmod +x "$COMMON/hooks/pre-commit"
	transcript exhausted
	agy 0.8
	before=$(git rev-parse HEAD)
	"$RELAY" tick
	[ "$(git rev-parse HEAD)" = "$before" ]
	[ "$(state_get holder)" = "antigravity" ]
	grep -q "commit del relay fallito" "$RDIR/log"
	git status --porcelain | grep -q "PLAN.md"
}

# --- risveglio di Claude -------------------------------------------------------------

wake_state() {
	set_state "{\"holder\":\"claude-code\",\"since\":1,\"handback_at\":$(($(date +%s) - 700))}"
}

@test "risveglio: argomenti di systemd-run, una sola volta" {
	wake_state
	"$RELAY" tick
	[ -s "$CALLS/systemd-run" ]
	line=$(cat "$CALLS/systemd-run")
	[[ $line == *"--user"* ]]
	[[ $line == *"--unit=agents-relay-claude-"* ]]
	[[ $line == *"--working-directory=$REPO"* ]]
	[[ $line == *"$FAKE/claude -p "* ]]
	[[ $line == *"--permission-mode auto --model sonnet"* ]]
	[[ $line == *"riattivato da agents-relay"* ]]
	[[ $line == *"unregister"* ]]
	"$RELAY" tick
	[ "$(wc -l <"$CALLS/systemd-run")" -eq 1 ]
}

@test "risveglio: limite di frequenza di 30 minuti" {
	set_state "{\"holder\":\"claude-code\",\"since\":1,\"handback_at\":$(($(date +%s) - 700)),\"last_wake\":$(($(date +%s) - 1000))}"
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
	set_state "{\"holder\":\"claude-code\",\"since\":1,\"handback_at\":$(($(date +%s) - 2000)),\"last_wake\":$(($(date +%s) - 2500))}"
	"$RELAY" tick
	[ -s "$CALLS/systemd-run" ]
}

@test "risveglio: non prima di 10 minuti dal ritorno, non con una sessione viva, non se disattivato" {
	set_state "{\"holder\":\"claude-code\",\"since\":1,\"handback_at\":$(($(date +%s) - 300))}"
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
	wake_state
	session live 60
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
	rm "$COMMON/agents/sessions/live"
	sed -i 's/^wake_claude=1/wake_claude=0/' "$RDIR/config"
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
}

@test "v2.13.2: dopo il ripristino, una sessione viva ferma da oltre 15 minuti non blocca il risveglio" {
	set_state "{\"holder\":\"claude-code\",\"since\":1,\"handback_at\":$(($(date +%s) - 60)),\"engines\":{\"claude-code\":{\"restored_at\":$(($(date +%s) - 60)),\"state\":\"ok\"}}}"
	session live 1200
	"$RELAY" tick
	[ -s "$CALLS/systemd-run" ]
}

# v2.19.0: riavvio della sessione di coordinamento ferma (causa del fermo di 10 ore del 17/12/2026:
# la sessione viva senza ripristino di quota bloccava il risveglio, e `last_wake >= ref` lo bloccava
# dopo il primo avvio)
stall_state() {
	n=$(date +%s)
	set_state "{\"holder\":\"claude-code\",\"since\":1,\"handback_at\":$((n - 36000)),\"last_wake\":$((n - 35000))}"
}

@test "v2.19: sessione viva ferma da oltre 20 minuti con lavoro e quota: avvio headless, notifica una volta" {
	stall_state
	usage 20
	session live 3000
	"$RELAY" tick
	[ -s "$CALLS/systemd-run" ]
	line=$(cat "$CALLS/systemd-run")
	[[ $line == *"controllo continuo"* ]]
	[[ $line == *"3-4 in parallelo"* ]]
	[ "$(grep -c "sessione di coordinamento ferma" "$RDIR/log")" -eq 1 ]
	# la sessione dell'utente resta registrata
	[ -e "$COMMON/agents/sessions/live" ]
	# entro WAKE_INTERVAL non si riavvia di nuovo, ne' si rinotifica
	"$RELAY" tick
	[ "$(wc -l <"$CALLS/systemd-run")" -eq 1 ]
	[ "$(grep -c "sessione di coordinamento ferma" "$RDIR/log")" -eq 1 ]
}

@test "v2.19: sessione viva attiva (heartbeat recente): nessun riavvio" {
	stall_state
	usage 20
	session live 120
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
}

@test "v2.19: sessione ferma ma istanza headless gia' attiva: nessun duplicato" {
	stall_state
	usage 20
	session live 3000
	touch "$CALLS/active"
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
}

@test "v2.19: sessione ferma con quota esaurita: nessun riavvio" {
	stall_state
	session live 3000
	transcript exhausted
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
}

@test "v2.19: sessione ferma con la riserva di quota (finestra breve o settimanale): nessun riavvio" {
	stall_state
	session live 3000
	usage 90
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
	stall_state
	usage 20 3600 85
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
}

@test "v2.19: sub-agent in background attivi: la sessione non e' ferma" {
	stall_state
	usage 20
	session live 3000
	d="$HOME/.claude/projects/proj"
	mkdir -p "$d/sess/subagents"
	printf '{"type":"user","cwd":"%s","timestamp":"%s","message":{"content":"x"}}\n' "$REPO" "$(date -u -d '-2 hours' +%Y-%m-%dT%H:%M:%SZ)" >"$d/sess.jsonl"
	echo '{}' >"$d/sess/subagents/agent-1.jsonl"
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
}

@test "v2.19: dry-run non avvia nulla" {
	stall_state
	usage 20
	session live 3000
	"$RELAY" tick --dry-run
	[ ! -e "$CALLS/systemd-run" ]
}

@test "risveglio: non se il risveglio precedente e' ancora attivo o senza lavoro" {
	wake_state
	touch "$CALLS/active"
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
	rm "$CALLS/active"
	plan "| T1 | done | - | standard | a | claude-code | Fatto |"
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
}

# --- comandi vari ----------------------------------------------------------------------

@test "install-units --print mostra le unita' senza scriverle" {
	run "$RELAY" install-units --print
	[ "$status" -eq 0 ]
	[[ $output == *"agents-relay.service"* ]]
	[[ $output == *"Type=oneshot"* ]]
	[[ $output == *"$RELAY tick-all"* ]]
	[[ $output == *"OnBootSec=2min"* ]]
	[[ $output == *"OnUnitActiveSec=3min"* ]]
	[[ $output == *"Persistent=true"* ]]
	[ ! -e "$HOME/.config/systemd" ]
	[ ! -e "$CALLS/systemctl" ]
}

@test "install-units e uninstall-units scrivono, abilitano e rimuovono" {
	run "$RELAY" install-units
	[ "$status" -eq 0 ]
	[ -f "$HOME/.config/systemd/user/agents-relay.timer" ]
	grep -q "daemon-reload" "$CALLS/systemctl"
	grep -q "enable --now agents-relay.timer" "$CALLS/systemctl"
	"$RELAY" uninstall-units
	[ ! -e "$HOME/.config/systemd/user/agents-relay.service" ]
}

@test "enable e disable gestiscono config ed elenco dei repository" {
	grep -qxF "$REPO" "$GS/repos"
	grep -qx "claude_low_pct=85" "$RDIR/config"
	grep -qx "agy_group=Gemini Models" "$RDIR/config"
	[ "$(stat -c %a "$RDIR")" = "700" ]
	"$RELAY" disable
	! grep -qxF "$REPO" "$GS/repos"
	run "$RELAY" tick
	[ "$status" -eq 2 ]
}

@test "brief: salva, sostituisce, aggiunge, stampa e valida l'id" {
	echo uno | "$RELAY" brief T1 - >/dev/null
	echo due >"$BATS_TEST_TMPDIR/b.md"
	"$RELAY" brief T1 "$BATS_TEST_TMPDIR/b.md" --append >/dev/null
	run "$RELAY" brief T1
	[ "$output" = "$(printf 'uno\ndue')" ]
	echo nuovo | "$RELAY" brief T1 - >/dev/null
	run "$RELAY" brief T1
	[ "$output" = "nuovo" ]
	run "$RELAY" brief "../x" -
	[ "$status" -eq 2 ]
}

@test "tick-all esegue il passo su ogni repository attivo; status mostra i segnali" {
	transcript exhausted
	agy 0.8
	cd /
	run "$RELAY" tick-all
	[ "$status" -eq 0 ]
	[ "$(state_get holder)" = "antigravity" ]
	cd "$REPO"
	run "$RELAY" status
	[[ $output == *"antigravity dal"* ]]
	[[ $output == *"esaurito fino alle"* ]]
}

# --- v2.2.0: quota del ricevente, effort, attesa, avvio di Antigravity ------------------

@test "v2.2: nessun passaggio se la quota di Antigravity non copre l'effort del task" {
	transcript exhausted
	agy 0.3 # 5h al 30%: non copre L (unita' di Antigravity)
	plan "| T1 | in-progress | -  | frontier | a | claude-code | Task grosso |"
	git commit -qam "piano frontier"
	"$RELAY" tick
	[ "$(state_get holder)" = "claude-code" ]
	grep -q "nessun engine puo' proseguire, attendo" "$RDIR/log"
	grep -q "L (servono 5h 90%" "$RDIR/log"
}

@test "v2.2: l'Effort del brief prevale sul tier" {
	transcript exhausted
	agy 0.3
	plan "| T1 | in-progress | -  | frontier | a | claude-code | Task grosso |"
	git commit -qam "piano frontier"
	printf 'Effort: S\nresta poco da fare\n' | "$RELAY" brief T1 -
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
}

@test "v2.2: passaggio quando la quota di Antigravity copre l'effort" {
	transcript exhausted
	agy 0.9
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
}

@test "v2.2: niente ritorno a Claude se la sua quota non copre il lavoro" {
	agy_state
	usage 85 # 15% residuo: non copre M (20%)
	agy 0.05
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
	grep -q "nessun engine puo' proseguire" "$RDIR/log"
}

@test "v2.2: yield di Claude rifiutato se Antigravity non copre l'effort" {
	agy 0.1
	run "$RELAY" yield claude-code
	[ "$status" -eq 1 ]
	[[ "$output" == *"Antigravity non puo' prendere il lavoro"* ]]
	! grep -q "Passaggio ad Antigravity" .agents/HANDOFF.md
}

@test "v2.2: con la palla ad Antigravity e quota sufficiente, avvio headless di agy" {
	agy_state
	usage 99
	agy 0.8
	printf 'agy_model=gemini-4-neon-high\n' >>"$RDIR/config"
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
	for _ in 1 2 3 4 5; do [ -s "$CALLS/agy" ] && break; sleep 0.2; done
	grep -q -- "-p .* --model gemini-4-neon-high" "$CALLS/agy"
	grep -q -- "--add-dir $REPO" "$CALLS/agy"
	grep -q "Antigravity avviato" "$RDIR/log"
	# un secondo tick entro WAKE_INTERVAL non riavvia
	"$RELAY" tick
	sleep 0.3
	[ "$(wc -l <"$CALLS/agy")" -eq 1 ]
}

@test "v2.2.2: da un servizio systemd agy non si avvia, si avvisa una volta" {
	agy_state
	usage 99
	agy 0.8
	INVOCATION_ID=x "$RELAY" tick
	INVOCATION_ID=x "$RELAY" tick
	sleep 0.3
	[ ! -e "$CALLS/agy" ]
	[ "$(grep -c "dal servizio non e' possibile" "$RDIR/log")" -eq 1 ]
	"$RELAY" wake-agy
	for _ in 1 2 3 4 5; do [ -s "$CALLS/agy" ] && break; sleep 0.2; done
	[ -s "$CALLS/agy" ]
}

@test "v2.2.2: yield di Claude avvia subito Antigravity dalla sessione" {
	agy 0.8
	usage 30
	plan "| T1 | in-progress | -  | standard | a | claude-code | Primo task |"
	git commit -qam "piano"
	set_state "{\"holder\":\"claude-code\",\"since\":1}"
	"$RELAY" yield claude-code
	[ "$(state_get holder)" = "antigravity" ]
	for _ in 1 2 3 4 5; do [ -s "$CALLS/agy" ] && break; sleep 0.2; done
	[ -s "$CALLS/agy" ]
}

@test "v2.2: niente avvio di agy se la sua quota non copre il lavoro" {
	agy_state
	usage 99
	agy 0.16
	plan "| T1 | in-progress | -  | frontier | a | antigravity | Task grosso |"
	git commit -qam "piano"
	"$RELAY" tick
	[ ! -f "$CALLS/systemd-run" ] || ! grep -q -- "--unit=agents-relay-agy-" "$CALLS/systemd-run"
}

@test "v2.2: status mostra l'effort e la copertura per i due engine" {
	agy 0.8
	usage 30
	run "$RELAY" status
	[ "$status" -eq 0 ]
	[[ "$output" == *"Effort Claude:"* ]]
	[[ "$output" == *"Effort Antigravity:"* ]]
}


@test "v2.2.1: sessione con PID registrato attivo resta viva anche con heartbeat vecchio" {
	agy 0.8
	set_state "{\"holder\":\"claude-code\",\"since\":1}"
	mkdir -p "$COMMON/agents/sessions"
	printf 'harness=claude-code\nmodel=-\npid=%s\nstarted=1\nheartbeat=%s\n' "$$" "$(($(date +%s) - 900))" >"$COMMON/agents/sessions/pid"
	"$RELAY" tick
	[ "$(state_get holder)" = "claude-code" ]
	[ ! -e "$CALLS/systemd-run" ]
}

@test "v2.2.1: un processo claude nel repository rende viva la sessione" {
	agy 0.8
	set_state "{\"holder\":\"claude-code\",\"since\":1}"
	session old 5000
	mkdir -p "$BATS_TEST_TMPDIR/proc"
	# lo script resta in bash (niente exec): il processo ha comm "claude" e cwd nel repository
	printf '#!/bin/bash\nwhile :; do sleep 1; done\n' >"$BATS_TEST_TMPDIR/proc/claude"
	chmod +x "$BATS_TEST_TMPDIR/proc/claude"
	"$BATS_TEST_TMPDIR/proc/claude" &
	pid=$!
	unset AGENTS_RELAY_NO_PROC_SCAN
	run "$RELAY" status
	kill "$pid"
	[[ "$output" == *"sessione viva: si"* ]]
	export AGENTS_RELAY_NO_PROC_SCAN=1
	export AGENTS_RELAY_ENV_KEEP=CALLS,FAKE_AGY,FAKE_GH
	run "$RELAY" status
	[[ "$output" == *"sessione viva: no"* ]]
}

copilot_quota() { # copilot_quota <percent_remaining>
	printf '{"quota_snapshots":{"chat":{"percent_remaining":%s,"unlimited":false}}}' "$1" >"$FAKE_GH"
}

@test "v2.24: un task standard non assegnato non va a Copilot ma a un altro engine; con harness copilot lo prende" {
	copilot_quota 80
	agy_state
	usage 99
	agy 0.8
	plan "| T1 | todo | -  | standard | a | - | Autorizzazione |"
	git commit -qam "piano"
	echo "Effort: S" | "$RELAY" brief T1 - >/dev/null
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/agy" ] && break; sleep 0.2; done
	grep -q -- "claim <id> T1" "$CALLS/agy"
	[ ! -e "$CALLS/copilot" ]
	run "$RELAY" strategy
	[[ "$output" != *"T1"*"-> copilot"* ]]
	plan "| T2 | todo | -  | standard | b | copilot | Di Copilot |"
	git commit -qam "assegnato"
	echo "Effort: S" | "$RELAY" brief T2 - >/dev/null
	set_state '{"holder":"claude-code","since":1}'
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	grep -q -- "-p .*claim <id> T2" "$CALLS/copilot"
}

@test "v2.3: Copilot prende un task S assegnato, con permessi limitati" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |
| T2 | todo | -  | standard | b | copilot | Task medio |"
	git commit -qam "piano"
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	grep -q -- "-p .*claim <id> T1" "$CALLS/copilot"
	grep -q -- "--deny-tool shell(git push)" "$CALLS/copilot"
	! grep -q "T2" "$CALLS/copilot"
	grep -q "Copilot avviato (task T1" "$RDIR/log"
}

@test "v2.3: Copilot non parte senza quota, da systemd o senza task S" {
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	copilot_quota 5
	"$RELAY" tick
	copilot_quota 80
	INVOCATION_ID=x "$RELAY" tick
	sleep 0.3
	[ ! -e "$CALLS/copilot" ]
	plan "| T1 | todo | -  | veloce | a | antigravity | Task piccolo |"
	git commit -qam "piano 2"
	"$RELAY" tick
	sleep 0.3
	[ ! -e "$CALLS/copilot" ]
}

@test "v2.3: status mostra quota di Copilot e stato del demone" {
	copilot_quota 42
	run "$RELAY" status
	[[ "$output" == *"Copilot:       quota chat 42%, demone: spento"* ]]
}

@test "v2.16: con OmniRoute installato Copilot prova prima il modello nativo del piano, poi OmniRoute" {
	mkdir -p "$BATS_TEST_TMPDIR/omni" "$HOME/.config/harness-skills"
	echo '{"data":[]}' >"$BATS_TEST_TMPDIR/omni/models"
	printf 'sk-test-segreta' >"$HOME/.config/harness-skills/omniroute-copilot.key"
	sed -i "s#^copilot_omni_url=.*#copilot_omni_url=file://$BATS_TEST_TMPDIR/omni#" "$RDIR/config"
	copilot_quota 80
	plan "| T2 | todo | - | veloce | b | copilot | Piccolo |"
	git commit -qam "piano"
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	grep -q -- "--model auto" "$CALLS/copilot"
	[ ! -e "$CALLS/bwrap" ]
}

@test "v2.16: con copilot_native_first=0 Copilot usa subito OmniRoute" {
	mkdir -p "$BATS_TEST_TMPDIR/omni" "$HOME/.config/harness-skills"
	echo '{"data":[]}' >"$BATS_TEST_TMPDIR/omni/models"
	printf 'sk-test-segreta' >"$HOME/.config/harness-skills/omniroute-copilot.key"
	sed -i "s#^copilot_omni_url=.*#copilot_omni_url=file://$BATS_TEST_TMPDIR/omni#" "$RDIR/config"
	copilot_quota 80
	echo "copilot_native_first=0" >>"$RDIR/config"
	plan "| T2 | todo | - | veloce | b | copilot | Piccolo |"
	git commit -qam "piano"
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	grep -q -- "--model nvidia/" "$CALLS/copilot"
}

@test "v2.4: Copilot con OmniRoute: sandbox, chiave solo nell'ambiente, mai task frontier" {
	mkdir -p "$BATS_TEST_TMPDIR/omni" "$HOME/.config/harness-skills"
	echo '{"data":[]}' >"$BATS_TEST_TMPDIR/omni/models"
	printf 'sk-test-segreta' >"$HOME/.config/harness-skills/omniroute-copilot.key"
	sed -i "s#^copilot_omni_url=.*#copilot_omni_url=file://$BATS_TEST_TMPDIR/omni#" "$RDIR/config"
	plan "| T1 | todo | - | frontier | a | copilot | Sicurezza |
| T2 | todo | - | veloce | b | copilot | Piccolo |"
	git commit -qam "piano"
	GH_TOKEN=gh-segreto SSH_AUTH_SOCK=/x CLAUDE_CODE_MESSAGING_TOKEN=t ANTHROPIC_API_KEY=k MIO_SECRET=s "$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot-envnames" ] && break; sleep 0.2; done
	! grep -Eq '^(GH_TOKEN|SSH_AUTH_SOCK|CLAUDE.*|ANTHROPIC.*|MIO_SECRET)$' "$CALLS/copilot-envnames"
	grep -qx "PATH" "$CALLS/copilot-envnames"
	grep -q -- "-p .*claim <id> T2" "$CALLS/copilot"
	! grep -q "T1" "$CALLS/copilot"
	grep -q -- "--model nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b" "$CALLS/copilot"
	grep -q -- "--secret-env-vars COPILOT_PROVIDER_API_KEY" "$CALLS/copilot"
	grep -q -- "--allow-tool write shell(git:\*)" "$CALLS/copilot"
	grep -q -- "--tmpfs $HOME/.config" "$CALLS/bwrap"
	grep -q -- "--ro-bind $REPO/.git/HEAD $REPO/.git/HEAD" "$CALLS/bwrap"
	grep -q -- "--bind $REPO/.worktrees/T2 $REPO/.worktrees/T2" "$CALLS/bwrap"
	! grep -q -- "--bind $REPO/.worktrees $REPO/.worktrees " "$CALLS/bwrap"
	[ "$(git -C "$REPO/.worktrees/T2" branch --show-current)" = "agent/copilot/T2" ]
	[ "$(git -C "$REPO" branch --show-current)" = "main" ]
	grep -q "key=si gh= home=$GS/copilot-home" "$CALLS/copilot-env"
	! grep -rq "sk-test-segreta" "$CALLS" "$RDIR/log"
	grep -q "Copilot avviato (task T2, omniroute" "$RDIR/log"
	run "$RELAY" status
	[[ "$output" == *"Copilot:       omniroute nvidia/moonshotai/kimi-k3.1-pro raggiungibile"* ]]
}

@test "v2.4: Copilot con OmniRoute non parte se OmniRoute non risponde" {
	mkdir -p "$HOME/.config/harness-skills"
	printf 'sk-test' >"$HOME/.config/harness-skills/omniroute-copilot.key"
	sed -i "s#^copilot_omni_url=.*#copilot_omni_url=file://$BATS_TEST_TMPDIR/assente#" "$RDIR/config"
	plan "| T2 | todo | - | veloce | b | copilot | Piccolo |"
	git commit -qam "piano"
	"$RELAY" tick
	sleep 0.3
	[ ! -e "$CALLS/copilot" ]
}

branch_with_work() { # branch_with_work <branch>: branch con un commit proprio
	git checkout -qb "$1"
	echo lavoro >"lavoro-$$.txt"
	git add "lavoro-$$.txt"
	git commit -qm "lavoro"
	git checkout -q -
}

@test "v2.5.2: Copilot non rilancia un task che ha gia' un branch agent/*/<task>" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	branch_with_work agent/copilot/T1
	"$RELAY" tick
	sleep 0.3
	[ ! -e "$CALLS/copilot" ]
}

@test "v2.9.1: Copilot riprende un task con branch esistente se il brief dice Riprendi: si, una volta" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	git branch agent/copilot/T1
	printf 'Effort: S\nRIFACIMENTO: correggi i test\nRiprendi: si\n' | "$RELAY" brief T1 -
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	grep -q -- "-p .*claim <id> T1" "$CALLS/copilot"
	[ "$(git -C "$REPO/.worktrees/T1" branch --show-current)" = "agent/copilot/T1" ]
	run "$RELAY" brief T1
	[[ "$output" == *"Riprendi: avviato "* ]]
	[[ "$output" != *"Riprendi: si"* ]]
	[[ "$output" == *"RIFACIMENTO: correggi i test"* ]]
}

@test "v2.9.1: senza il marcatore un task con branch esistente non riparte" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	branch_with_work agent/copilot/T1
	printf 'Effort: S\nRiprendi: no\n' | "$RELAY" brief T1 -
	"$RELAY" tick
	sleep 0.3
	[ ! -e "$CALLS/copilot" ]
}

@test "v2.9.2: dopo un 429 di Copilot il relay attende invece di lanciare il task successivo" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	printf 'Error: 429 credentials cooling down\n' >"$RDIR/copilot-1.log"
	"$RELAY" tick
	sleep 0.3
	[ ! -e "$CALLS/copilot" ]
	touch -d "-31 minutes" "$RDIR/copilot-1.log"
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	grep -q -- "-p .*claim <id> T1" "$CALLS/copilot"
}

@test "v2.9.2: le sessioni di Copilot rimaste dopo un'uscita si chiudono prima del lancio" {
	copilot_quota 80
	cat >"$FAKE/fake-coord" <<'EOS'
#!/bin/bash
printf '%s\n' "$*" >>"$CALLS/coord"
EOS
	chmod +x "$FAKE/fake-coord"
	export AGENTS_RELAY_COORD="$FAKE/fake-coord"
	mkdir -p "$COMMON/agents/sessions"
	old=$(( $(date +%s) - 3600 ))
	printf 'harness=copilot\nbranch=agent/copilot/T9\nheartbeat=%s\n' "$old" >"$COMMON/agents/sessions/copilot-1-a"
	printf 'harness=copilot\nbranch=agent/copilot/T8\nheartbeat=%s\n' "$(date +%s)" >"$COMMON/agents/sessions/copilot-2-b"
	printf 'harness=claude-code\nbranch=agent/claude-code/T7\nheartbeat=%s\n' "$old" >"$COMMON/agents/sessions/claude-3-c"
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	"$RELAY" tick
	[ "$(cat "$CALLS/coord")" = "unregister copilot-1-a" ]
	grep -q "sessione di Copilot orfana chiusa: copilot-1-a (ok)" "$RDIR/log"
}

@test "v2.6: Copilot con OmniRoute prende anche task M non frontier, mai L" {
	mkdir -p "$BATS_TEST_TMPDIR/omni" "$HOME/.config/harness-skills"
	echo '{"data":[]}' >"$BATS_TEST_TMPDIR/omni/models"
	printf 'sk-test' >"$HOME/.config/harness-skills/omniroute-copilot.key"
	sed -i "s#^copilot_omni_url=.*#copilot_omni_url=file://$BATS_TEST_TMPDIR/omni#" "$RDIR/config"
	plan "| T1 | todo | - | standard | a | copilot | Grande |
| T2 | todo | - | standard | b | copilot | Medio |"
	git commit -qam "piano"
	printf 'Effort: L\ngrande\n' | "$RELAY" brief T1 -
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	grep -q -- "-p .*claim <id> T2" "$CALLS/copilot"
	! grep -q "T1" "$CALLS/copilot"
}

@test "v2.8: finito un task, Copilot riparte dopo l'attesa minima, non dopo mezz'ora" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	set_state "{\"holder\":\"claude-code\",\"since\":1,\"last_copilot_wake\":$(($(date +%s) - 120))}"
	"$RELAY" tick
	sleep 0.3
	[ ! -e "$CALLS/copilot" ]
	set_state "{\"holder\":\"claude-code\",\"since\":1,\"last_copilot_wake\":$(($(date +%s) - 700))}"
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	grep -q "Copilot avviato (task T1" "$RDIR/log"
}

# --- v2.10.0: ripartenza al ripristino, strategia, demone sempre attivo ----------------

# transcript della sessione interattiva nel repository: exhausted (limite attivo),
# stuck (limite scaduto, ultimo record = errore) o active (lavoro dopo l'errore)
main_transcript() {
	local d="$HOME/.claude/projects/repo" err_at reset_at
	mkdir -p "$d"
	if [ "$1" = exhausted ]; then
		err_at=$(date -u -d "-10 minutes" +%Y-%m-%dT%H:%M:%SZ)
		reset_at=$(date -u -d "+2 hours" +%-I:%M%P)
	else
		err_at=$(date -u -d "-3 hours" +%Y-%m-%dT%H:%M:%SZ)
		reset_at=$(date -u -d "-2 hours" +%-I:%M%P)
	fi
	{
		printf '{"type":"user","cwd":"%s","timestamp":"%s","message":{"content":"lavora"}}\n' "$REPO" "$err_at"
		printf '{"type":"assistant","cwd":"%s","timestamp":"%s","isApiErrorMessage":true,"message":{"content":[{"type":"text","text":"You'"'"'ve hit your 5-hour limit \xc2\xb7 resets %s (UTC)"}]}}\n' "$REPO" "$err_at" "$reset_at"
		if [ "$1" = active ]; then
			printf '{"type":"user","cwd":"%s","timestamp":"%s","message":{"content":"continua"}}\n' "$REPO" "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
		fi
	} >"$d/sess.jsonl"
}

pystrat() { # pystrat <json con items, engines, t>: stampa id=engine|attesa:motivo
	python3 - "$RELAY" "$1" <<'EOS'
import sys, json, importlib.machinery, importlib.util
l = importlib.machinery.SourceFileLoader("ar", sys.argv[1])
m = importlib.util.module_from_spec(importlib.util.spec_from_loader("ar", l))
l.exec_module(m)
d = json.loads(sys.argv[2])
for e in d["engines"].values():
    e["cap"] = tuple(e.get("cap") or (None, None))
for s in m.plan_strategy(d["items"], d["engines"], dict(m.DEFAULTS), d.get("t", 1000.0)):
    print("%s=%s:%s" % (s["id"], "attesa" if s["wait"] else s["engine"], s["reason"]))
EOS
}

ENG_ALL='"tiers":["frontier","standard","veloce"]'
item() { # item <id> <stato> <tier> <effort> [harness]
	printf '{"id":"%s","line":0,"stato":"%s","tier":"%s","effort":"%s","harness":"%s","bocciature":0}' "$1" "$2" "$3" "$4" "${5:--}"
}

@test "v2.10: al ripristino di Claude risveglio immediato, senza WAKE_INTERVAL e HANDBACK_WAIT; strategia nell'handoff" {
	n=$(date +%s)
	set_state "{\"holder\":\"claude-code\",\"since\":$n,\"handback_at\":$n,\"last_wake\":$((n - 100))}"
	transcript exhausted
	agy 0.05
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
	[ "$(python3 -c "import json;print(json.load(open('$RDIR/state.json'))['engines']['claude-code']['state'])")" = exhausted ]
	transcript expired
	"$RELAY" tick
	[ -s "$CALLS/systemd-run" ]
	grep -q "quota ripristinata: claude-code" "$RDIR/log"
	grep -q "Claude Code risvegliato al ripristino della quota" "$RDIR/log"
	grep -q "^### Strategia al ripristino di claude-code" .agents/HANDOFF.md
	grep -q "^| T1 | in-progress | standard | M | claude-code | continua" .agents/HANDOFF.md
	git log --format=%s | grep -qx "chore(relay): strategia al ripristino di claude-code"
	# il ripristino vale una volta: al passo successivo tornano i limiti di frequenza
	"$RELAY" tick
	[ "$(wc -l <"$CALLS/systemd-run")" -eq 1 ]
}

@test "v2.10: al ripristino la palla torna da Antigravity senza aspettare MIN_DWELL" {
	agy_state
	set_state "{\"holder\":\"antigravity\",\"since\":$(date +%s)}"
	transcript exhausted
	agy 0.9
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
	transcript expired
	"$RELAY" tick
	[ "$(state_get holder)" = "claude-code" ]
	[ -s "$CALLS/systemd-run" ]
}

@test "v2.10: sessione viva ma ferma sull'errore di limite: al ripristino parte Claude headless" {
	session live 60
	main_transcript exhausted
	agy 0.05
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
	main_transcript stuck
	"$RELAY" tick
	[ -s "$CALLS/systemd-run" ]
	grep -q "la sessione aperta e' ferma dall'esaurimento" "$RDIR/log"
}

@test "v2.10: sessione viva che ha ripreso a lavorare dopo il limite: nessun risveglio" {
	session live 60
	main_transcript exhausted
	agy 0.05
	"$RELAY" tick
	sleep 1
	main_transcript active
	session live 0
	"$RELAY" tick
	[ ! -e "$CALLS/systemd-run" ]
}

@test "v2.10: strategia, un task frontier non va mai a Copilot: si attende" {
	run pystrat "{\"items\":[$(item T1 todo frontier S)],\"engines\":{
		\"claude-code\":{\"state\":\"exhausted\",\"reset_at\":99999,$ENG_ALL,\"rank\":1},
		\"antigravity\":{\"state\":\"low\",$ENG_ALL,\"rank\":2},
		\"copilot\":{\"state\":\"ok\",\"tiers\":[\"standard\",\"veloce\"],\"rank\":99,\"worker\":true,\"free\":true,\"sizes\":[\"S\",\"M\"]}}}"
	[ "$status" -eq 0 ]
	[[ $output == "T1=attesa:attesa del ripristino:"* ]]
	[[ $output == *"copilot (modelli gratuiti, mai frontier"* ]]
}

@test "v2.10: strategia, solo un engine inadeguato disponibile: attesa, mai ripiego" {
	run pystrat "{\"items\":[$(item T1 todo standard M)],\"engines\":{
		\"claude-code\":{\"state\":\"exhausted\",$ENG_ALL,\"rank\":1},
		\"antigravity\":{\"state\":\"exhausted\",$ENG_ALL,\"rank\":2},
		\"copilot\":{\"state\":\"ok\",\"tiers\":[\"standard\",\"veloce\"],\"rank\":99,\"worker\":true,\"sizes\":[\"S\"]}}}"
	[[ $output == "T1=attesa:"* ]]
	[[ $output == *"copilot (effort M fuori dal suo ambito)"* ]]
	# nessun modello per il tier nella tabella: inadeguato
	run pystrat "{\"items\":[$(item T2 todo veloce S)],\"engines\":{
		\"claude-code\":{\"state\":\"exhausted\",$ENG_ALL,\"rank\":1},
		\"antigravity\":{\"state\":\"ok\",\"tiers\":[\"frontier\"],\"rank\":2}}}"
	[[ $output == "T2=attesa:"*"antigravity (nessun modello veloce nella tabella)"* ]]
}

@test "v2.10: strategia, vince il migliore in graduatoria la cui quota copre l'effort" {
	eng() { # eng <cap5 claude>
		printf '{"claude-code":{"state":"ok","cap":[%s,0.9],%s,"rank":1},"antigravity":{"state":"ok","cap":[0.9,0.9],%s,"rank":2}}' "$1" "$ENG_ALL" "$ENG_ALL"
	}
	# v2.15.0: a parita' di modello vince il canale meno costoso, anche per Opus/frontier; Claude Code
	# e' di riserva e prende il lavoro se l'altro non ha quota, o dopo due bocciature o due fallimenti
	run pystrat "{\"items\":[$(item T1 todo frontier M)],\"engines\":$(eng 0.8)}"
	[[ $output == "T1=antigravity:costo minimo: Claude Code resta di riserva"* ]]
	run pystrat "{\"items\":[$(item T5 todo standard M)],\"engines\":$(eng 0.8)}"
	[[ $output == "T5=antigravity:costo minimo: Claude Code resta di riserva"* ]]
	run pystrat "{\"items\":[$(item T5 todo standard M | sed 's/"bocciature":0/"bocciature":2/')],\"engines\":$(eng 0.8)}"
	[[ $output == "T5=claude-code:migliore in graduatoria con quota" ]]
	run pystrat "{\"items\":[$(item T6 todo frontier M | sed 's/"bocciature":0/"bocciature":0,"fallimenti":2/')],\"engines\":$(eng 0.8)}"
	[[ $output == "T6=claude-code:migliore in graduatoria con quota" ]]
	# se e' l'unico disponibile, Claude Code prende il lavoro
	run pystrat "{\"items\":[$(item T5 todo standard M)],\"engines\":{\"claude-code\":{\"state\":\"ok\",\"cap\":[0.9,0.9],$ENG_ALL,\"rank\":1},\"antigravity\":{\"state\":\"exhausted\",$ENG_ALL,\"rank\":2}}}"
	[[ $output == "T5=claude-code:"* ]]
	# una revisione non va all'autore
	run pystrat "{\"items\":[$(item T3 review frontier S claude-code)],\"engines\":$(eng 0.8)}"
	[[ $output == "T3=antigravity:"* ]]
	run pystrat "{\"items\":[$(item T3 review frontier S antigravity)],\"engines\":$(eng 0.8)}"
	[[ $output == "T3=claude-code:"* ]]
	# il worker a costo minimo prende i suoi task se e' disponibile
	run pystrat "{\"items\":[$(item T4 todo veloce S copilot)],\"engines\":{\"claude-code\":{\"state\":\"ok\",$ENG_ALL,\"rank\":1},
		\"copilot\":{\"state\":\"ok\",\"tiers\":[\"standard\",\"veloce\"],\"rank\":99,\"worker\":true,\"sizes\":[\"S\"]}}}"
	[[ $output == "T4=copilot:adeguato, costo minimo" ]]
}

@test "v2.15.0: strategia, con Claude in ripristino a breve il lavoro va comunque all'engine disponibile meno costoso" {
	eng() { # eng <reset di claude>
		printf '{"claude-code":{"state":"exhausted","reset_at":%s,%s,"rank":1},"antigravity":{"state":"ok","cap":[0.9,0.9],%s,"rank":2}}' "$1" "$ENG_ALL" "$ENG_ALL"
	}
	run pystrat "{\"t\":1000,\"items\":[$(item T1 todo frontier M)],\"engines\":$(eng 2800)}"
	[[ $output == "T1=antigravity:"* ]]
	run pystrat "{\"t\":1000,\"items\":[$(item T1 todo frontier M)],\"engines\":$(eng 19000)}"
	[[ $output == "T1=antigravity:"* ]]
	# revisione: stesso criterio; l'attesa del migliore vale solo per il lavoro scalato su Claude Code
	run pystrat "{\"t\":1000,\"items\":[$(item T3 review frontier S copilot)],\"engines\":$(eng 19000)}"
	[[ $output == "T3=antigravity:"* ]]
	run pystrat "{\"t\":1000,\"items\":[$(item T6 todo frontier M | sed 's/"bocciature":0/"bocciature":2/')],\"engines\":$(eng 2800)}"
	[[ $output == "T6=attesa:attesa di claude-code (migliore in graduatoria)"* ]]
}

@test "v2.10: Copilot non prende un task frontier nemmeno con il piano GitHub (si attende)" {
	copilot_quota 80
	plan "| T1 | todo | -  | frontier | a | copilot | Sicurezza piccola |"
	git commit -qam "piano"
	echo "Effort: S" | "$RELAY" brief T1 - >/dev/null
	"$RELAY" tick
	sleep 0.3
	[ ! -e "$CALLS/copilot" ]
	run "$RELAY" strategy
	[ "$status" -eq 0 ]
	[[ $output == *"Quote: claude-code"* ]]
	[[ $output == *"T1"*"frontier"* ]]
	run "$RELAY" strategy --json
	echo "$output" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['strategy'][0]['id']=='T1'"
}

@test "v2.12.5: status --json include la strategia con un task pronto assegnato" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	echo "Effort: S" | "$RELAY" brief T1 - >/dev/null
	run "$RELAY" status --json
	[ "$status" -eq 0 ]
	echo "$output" | python3 -c "
import json,sys
d=json.load(sys.stdin)
s=d['strategy']
assert s[0]['id']=='T1' and s[0]['stato']=='todo' and s[0]['tier']=='veloce' and s[0]['effort']=='S'
assert s[0]['wait'] is False and s[0]['engine']=='copilot' and s[0]['reason']
assert set(s[0])=={'id','stato','tier','effort','engine','wait','reason','model'}"
}

@test "v2.10: il demone dorme fino al primo ripristino noto (+30 s), non oltre l'intervallo" {
	pysleep() {
		python3 - "$RELAY" <<'EOS'
import sys, importlib.machinery, importlib.util
l = importlib.machinery.SourceFileLoader("ar", sys.argv[1])
m = importlib.util.module_from_spec(importlib.util.spec_from_loader("ar", l))
l.exec_module(m)
print(m.daemon_sleep(300))
EOS
	}
	[ "$(pysleep)" = 300 ]
	n=$(date +%s)
	set_state "{\"holder\":\"claude-code\",\"engines\":{\"claude-code\":{\"state\":\"exhausted\",\"reset_at\":$((n + 100))},\"copilot\":{\"state\":\"low\",\"reset_at\":$((n + 200))}}}"
	s=$(pysleep)
	[ "$s" -ge 125 ] && [ "$s" -le 130 ]
	set_state "{\"holder\":\"claude-code\",\"engines\":{\"claude-code\":{\"state\":\"exhausted\",\"reset_at\":$((n + 9000))}}}"
	[ "$(pysleep)" = 300 ]
}

@test "v2.10: l'hook riavvia il demone spento, staccato e senza INVOCATION_ID, al massimo una volta al minuto" {
	INVOCATION_ID=servizio hook s1 >/dev/null
	[ "$(wc -l <"$CALLS/setsid")" -eq 1 ]
	grep -q -- "-f .*agents-relay daemon inv=$" "$CALLS/setsid"
	hook s2 >/dev/null
	[ "$(wc -l <"$CALLS/setsid")" -eq 1 ]
	run "$RELAY" ensure-daemon
	[[ $output == "demone del relay: avvio in corso" ]]
	# demone vivo (lock preso): nessun avvio
	rm -f "$GS/daemon-start.json"
	flock "$GS/daemon.lock" sleep 3 &
	sleep 0.3
	run "$RELAY" ensure-daemon
	[[ $output == "demone del relay: attivo" ]]
	wait
	[ "$(wc -l <"$CALLS/setsid")" -eq 1 ]
	# relay non attivo in nessun repository: niente da avviare
	"$RELAY" disable >/dev/null
	rm -f "$GS/daemon-start.json"
	run "$RELAY" ensure-daemon
	[[ $output == *"non necessario"* ]]
}

@test "v2.10: install-autostart idempotente, avvio senza INVOCATION_ID" {
	run "$RELAY" install-autostart
	[[ $output == *"installato:"* ]]
	grep -q "exec env -u INVOCATION_ID agents-relay daemon" "$HOME/.config/autostart/agents-relay.desktop"
	run "$RELAY" install-autostart
	[[ $output == *"invariato:"* ]]
}

# v2.10.1: fallback tra i modelli OmniRoute
omni_setup() {
	mkdir -p "$BATS_TEST_TMPDIR/omni" "$HOME/.config/harness-skills"
	echo '{"data":[]}' >"$BATS_TEST_TMPDIR/omni/models"
	printf 'sk-test-segreta' >"$HOME/.config/harness-skills/omniroute-copilot.key"
	sed -i "s#^copilot_omni_url=.*#copilot_omni_url=file://$BATS_TEST_TMPDIR/omni#" "$RDIR/config"
}

omni_tick() { # omni_tick <chiamate_attese>: tick e attesa del copilot finto e della sua uscita
	"$RELAY" tick
	for _ in 1 2 3 4 5 6 7 8 9 10; do
		[ "$(wc -l <"$CALLS/copilot" 2>/dev/null || echo 0)" -ge "$1" ] && break
		sleep 0.2
	done
	sleep 0.5
}

last_model() { grep -o -- "--model [^ ]*" "$CALLS/copilot" | tail -1 | cut -d' ' -f2; }

set_cooldown() { # set_cooldown <modello> <secondi da adesso>
	python3 - "$RDIR/state.json" "$1" "$2" <<'EOP'
import json, sys, time
p, m, d = sys.argv[1:4]
import os
st = json.load(open(p)) if os.path.exists(p) else {}
st.setdefault("omni_cooldown", {})[m] = time.time() + float(d)
json.dump(st, open(p, "w"))
EOP
}

@test "v2.10.1: un 504 su Kimi fa partire subito il lancio successivo con Nemotron, che riprende il task" {
	omni_setup
	plan "| T1 | todo | - | standard | a | copilot | Task medio |"
	git commit -qam "piano"
	printf 'Failed to get response from the AI model; retried 5 times\nLast error: [504]: Fetch timeout after 110000ms\n' >"$CALLS/copilot-out"
	omni_tick 1
	[ "$(last_model)" = "nvidia/moonshotai/kimi-k3.1-pro" ]
	rm "$CALLS/copilot-out"
	omni_tick 2
	[ "$(last_model)" = "nvidia/nvidia/nemotron-3-ultra-550b-a55b" ]
	grep -q "raffreddamento fino alle .* si passa al modello successivo" "$RDIR/log"
	grep -q "errore del fornitore" "$RDIR/log"
	grep -q "saltati: nvidia/moonshotai/kimi-k3.1-pro" "$RDIR/log"
	run "$RELAY" status
	[[ "$output" == *"omniroute nvidia/nvidia/nemotron-3-ultra-550b-a55b (in raffreddamento: nvidia/moonshotai/kimi-k3.1-pro"* ]]
	run "$RELAY" brief T1
	[[ "$output" == *"Nota relay: la sessione su nvidia/moonshotai/kimi-k3.1-pro"* ]]
}

@test "v2.17: errori consecutivi raddoppiano l'attesa (5, 10 minuti), un successo la azzera" {
	omni_setup
	plan "| T1 | todo | - | standard | a | copilot | Task medio |"
	git commit -qam "piano"
	printf 'Failed to get response from the AI model; retried 5 times\nLast error: [504]: Fetch timeout after 110000ms\n' >"$CALLS/copilot-out"
	omni_tick 1
	rm "$CALLS/copilot-out"
	omni_tick 2
	python3 -c "import json;st=json.load(open('$RDIR/state.json'));assert st['omni_fails']['nvidia/moonshotai/kimi-k3.1-pro']==1, st.get('omni_fails')"
}

@test "v2.17: con tutti i modelli gratuiti in raffreddamento Copilot risulta in attesa e il task standard passa ad altri engine" {
	omni_setup
	plan "| T1 | todo | - | standard | a | copilot | Task medio |"
	git commit -qam "piano"
	for m in nvidia/moonshotai/kimi-k3.1-pro nvidia/nvidia/nemotron-3-ultra-550b-a55b \
		nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b nvidia/poolside/laguna-xs-2.1; do
		set_cooldown "$m" 1200
	done
	run "$RELAY" strategy
	[[ "$output" == *"copilot quota bassa fino alle"* ]]
	[[ "$output" != *"T1"*"-> copilot"* ]]
}

@test "v2.10.1: il raffreddamento scade e si torna al primo modello" {
	omni_setup
	plan "| T1 | todo | - | standard | a | copilot | Task medio |"
	git commit -qam "piano"
	set_cooldown nvidia/moonshotai/kimi-k3.1-pro -60
	omni_tick 1
	[ "$(last_model)" = "nvidia/moonshotai/kimi-k3.1-pro" ]
}

@test "v2.10.1: con tutti i modelli in raffreddamento si attende" {
	omni_setup
	plan "| T1 | todo | - | standard | a | copilot | Task medio |"
	git commit -qam "piano"
	for m in nvidia/moonshotai/kimi-k3.1-pro nvidia/nvidia/nemotron-3-ultra-550b-a55b \
		nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b nvidia/poolside/laguna-xs-2.1; do
		set_cooldown "$m" 1200
	done
	"$RELAY" tick
	sleep 0.3
	[ ! -e "$CALLS/copilot" ]
	grep -q "nessun modello OmniRoute del tier standard disponibile" "$RDIR/log"
}

@test "v2.11.0: con tutti i modelli OmniRoute in raffreddamento ripiega sul piano GitHub (auto), senza sandbox" {
	omni_setup
	copilot_quota 80
	plan "| T1 | todo | - | standard | a | copilot | Task medio |"
	git commit -qam "piano"
	for m in nvidia/moonshotai/kimi-k3.1-pro nvidia/nvidia/nemotron-3-ultra-550b-a55b \
		nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b nvidia/poolside/laguna-xs-2.1; do
		set_cooldown "$m" 1200
	done
	omni_tick 1
	[ "$(last_model)" = "auto" ]
	grep -q "piano GitHub auto" "$RDIR/log"
	grep -q "ripiego sul piano GitHub" "$RDIR/log"
	! grep -q "COPILOT_PROVIDER_API_KEY" "$CALLS/copilot"
}

@test "v2.11.0: con il ripiego sul piano GitHub in raffreddamento si attende" {
	omni_setup
	copilot_quota 80
	plan "| T1 | todo | - | standard | a | copilot | Task medio |"
	git commit -qam "piano"
	for m in nvidia/moonshotai/kimi-k3.1-pro nvidia/nvidia/nemotron-3-ultra-550b-a55b \
		nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b nvidia/poolside/laguna-xs-2.1 github:auto; do
		set_cooldown "$m" 1200
	done
	"$RELAY" tick
	sleep 0.3
	[ ! -e "$CALLS/copilot" ]
	grep -q "nessun ripiego sul piano GitHub: attesa" "$RDIR/log"
}

@test "v2.11.0: un 429 sul piano GitHub mette in raffreddamento il ripiego" {
	omni_setup
	copilot_quota 80
	plan "| T1 | todo | - | standard | a | copilot | Task medio |"
	git commit -qam "piano"
	for m in nvidia/moonshotai/kimi-k3.1-pro nvidia/nvidia/nemotron-3-ultra-550b-a55b \
		nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b nvidia/poolside/laguna-xs-2.1; do
		set_cooldown "$m" 1200
	done
	printf 'Error [429]: rate limit exceeded\n' >"$CALLS/copilot-out"
	omni_tick 1
	rm "$CALLS/copilot-out"
	"$RELAY" tick
	sleep 0.3
	python3 -c "import json,sys; assert 'github:auto' in json.load(open(sys.argv[1]))['omni_cooldown']" "$RDIR/state.json"
}

@test "v2.11.0: con OmniRoute non raggiungibile ripiega sul piano GitHub" {
	omni_setup
	copilot_quota 80
	rm "$BATS_TEST_TMPDIR/omni/models"
	plan "| T1 | todo | - | standard | a | copilot | Task medio |"
	git commit -qam "piano"
	omni_tick 1
	[ "$(last_model)" = "auto" ]
	grep -q "OmniRoute non raggiungibile" "$RDIR/log"
}

@test "v2.10.1: un 410 mette il modello in raffreddamento per 24 ore, con notifica" {
	omni_setup
	plan "| T1 | todo | - | standard | a | copilot | Task medio |"
	git commit -qam "piano"
	printf 'Error [410]: model_shutdown\n' >"$CALLS/copilot-out"
	omni_tick 1
	rm "$CALLS/copilot-out"
	omni_tick 2
	python3 - "$RDIR/state.json" <<'EOP'
import json, sys, time
cd = json.load(open(sys.argv[1]))["omni_cooldown"]
d = cd["nvidia/moonshotai/kimi-k3.1-pro"] - time.time()
assert 23.5 * 3600 < d <= 24 * 3600, d
EOP
	grep -q "modello rimosso" "$RDIR/log"
	grep -q "modello rimosso" "$CALLS/notify-send"
}

@test "v2.10.1: la lista dei modelli dipende dal tier del task" {
	omni_setup
	plan "| T1 | todo | - | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	set_cooldown nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b 1200
	omni_tick 1
	[ "$(last_model)" = "nvidia/poolside/laguna-xs-2.1" ]
}

@test "v2.10.1: l'override copilot_omni_models viene rispettato" {
	omni_setup
	printf 'copilot_omni_models=nvidia/acme/uno, nvidia/acme/due\n' >>"$RDIR/config"
	plan "| T1 | todo | - | standard | a | copilot | Task medio |"
	git commit -qam "piano"
	set_cooldown nvidia/acme/uno 1200
	omni_tick 1
	[ "$(last_model)" = "nvidia/acme/due" ]
}

@test "v2.11.1: agy_group=auto legge la quota del gruppo del modello frontier scelto" {
	cat >"$FAKE_AGY" <<'EOJ'
{"command":{"data":{"groups":[{"name":"Gemini Models","description":"Gemini 4 Carbon","buckets":[
 {"id":"gemini-weekly","window":"weekly","remaining_fraction":0.1,"reset_time":"2030-01-02T00:00:00Z"}]},
 {"name":"Claude and GPT models","description":"Models within this group: Claude Opus 5.5","buckets":[
 {"id":"3p-weekly","window":"weekly","remaining_fraction":0.9,"reset_time":"2030-01-02T00:00:00Z"}]}]}}}
EOJ
	cat >"$FAKE/fake-coord" <<'EOS'
#!/bin/bash
[ "$1" = model ] && echo "${FAKE_AGY_MODEL:-gemini-4-carbon-high}"
EOS
	chmod +x "$FAKE/fake-coord"
	export AGENTS_RELAY_COORD="$FAKE/fake-coord"
	sed -i 's/^agy_group=.*/agy_group=auto/' "$RDIR/config"
	run "$RELAY" status
	[[ "$output" == *"Antigravity:   low (weekly 10%)"* ]]
	export FAKE_AGY_MODEL=claude-opus-5-5-high
	rm -f "$GS"/usage-agy*.json
	run "$RELAY" status
	[[ "$output" == *"Antigravity:   ok (weekly 90%)"* ]]
}

@test "v2.11.3: passaggio ad Antigravity se la settimanale di Claude non copre il lavoro" {
	usage 0 3600 94 # 5h libera, settimanale al 94%: non copre L
	agy 0.9
	plan "| T1 | in-progress | -  | frontier | a | claude-code | Task grosso |"
	git commit -qam "piano frontier"
	"$RELAY" tick
	[ "$(state_get holder)" = "antigravity" ]
	grep -q "quota di Claude insufficiente" "$RDIR/log"
	"$RELAY" tick # niente ritorno: la quota di Claude non copre ancora il lavoro
	[ "$(state_get holder)" = "antigravity" ]
}

@test "v2.11.3: con la settimanale di Claude sufficiente la palla resta a Claude" {
	usage 0 3600 50
	agy 0.9
	plan "| T1 | in-progress | -  | frontier | a | claude-code | Task grosso |"
	git commit -qam "piano frontier"
	"$RELAY" tick
	[ "$(state_get holder)" = "claude-code" ]
}

@test "v2.12.0: un branch senza commit propri (sessione fallita) si riprende" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	git branch agent/copilot/T1
	"$RELAY" tick
	for _ in 1 2 3 4 5 6 7 8 9 10; do [ -e "$CALLS/copilot" ] && break; sleep 0.2; done
	[ -e "$CALLS/copilot" ]
}

@test "v2.12.0: lavoro concluso in un branch e non integrato: segnalato da rivedere" {
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	git checkout -qb agent/copilot/T1
	sed -i 's/| T1 | todo |/| T1 | review |/' .agents/PLAN.md
	git commit -qam "T1 fatto"
	git checkout -q -
	"$RELAY" tick
	grep -q "da rivedere: T1 (agent/copilot/T1" "$RDIR/log"
	run "$RELAY" status
	[[ "$output" == *"Da rivedere:   T1 (agent/copilot/T1"* ]]
	[[ "$output" == *"T1       review"* ]]
}

@test "v2.12.0: finita una sessione di agy si rilancia dopo il gap breve, non dopo 30 minuti" {
	agy_state
	usage 99
	agy 0.8
	printf 'agy_model=gemini-4-neon-high\n' >>"$RDIR/config"
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/agy" ] && break; sleep 0.2; done
	python3 - "$RDIR/state.json" <<'EOP'
import json, sys, time
p = sys.argv[1]; st = json.load(open(p))
st.update(agy_ended_at=time.time() - 400, last_agy_wake=time.time() - 1000, agy_fails=0)
json.dump(st, open(p, "w"))
EOP
	"$RELAY" tick
	sleep 0.3
	[ "$(wc -l <"$CALLS/agy")" -eq 2 ]
}

@test "v2.12.1: un task in corso sul principale non e' da rivedere anche se il branch dice review" {
	plan "| T1 | in-progress | -  | veloce | a | antigravity | Task piccolo |"
	git commit -qam "piano"
	git checkout -qb agent/claude-code/T1
	sed -i 's/| T1 | in-progress |/| T1 | review |/' .agents/PLAN.md
	git commit -qam "wip T1"
	git checkout -q -
	"$RELAY" tick
	! grep -q "da rivedere: T1" "$RDIR/log"
}

@test "v2.12.3: le sessioni di Antigravity del relay si chiudono quando il processo e' terminato" {
	cat >"$FAKE/fake-coord" <<'EOS'
#!/bin/bash
printf '%s\n' "$*" >>"$CALLS/coord"
EOS
	chmod +x "$FAKE/fake-coord"
	export AGENTS_RELAY_COORD="$FAKE/fake-coord"
	n=$(date +%s)
	mkdir -p "$COMMON/agents/sessions"
	printf 'harness=antigravity\npid=-\nstarted=%s\nheartbeat=%s\n' "$((n - 30))" "$n" >"$COMMON/agents/sessions/antigravity-1-a"
	printf 'harness=antigravity\npid=-\nstarted=%s\nheartbeat=%s\n' "$((n - 9000))" "$n" >"$COMMON/agents/sessions/antigravity-2-b"
	python3 - "$RDIR/state.json" <<'EOP'
import json, os, sys, time
p = sys.argv[1]; st = json.load(open(p)) if os.path.exists(p) else {}
st.update(agy_pid=999999, last_agy_wake=time.time() - 120)
json.dump(st, open(p, "w"))
EOP
	"$RELAY" tick
	[ "$(cat "$CALLS/coord")" = "unregister antigravity-1-a" ]
	grep -q "sessione di Antigravity chiusa (processo terminato): antigravity-1-a" "$RDIR/log"
}

# --- v2.12.6: stop e restart di un task ------------------------------------------------

fake_worker() { # fake_worker <nome>: processo finto in background, registrato come copilot_pid di T1
	(exec -a "$1" sleep 30) &
	WPID=$!
	set_state "{\"holder\":\"claude-code\",\"since\":1,\"copilot_pid\":$WPID,\"copilot_last\":{\"task\":\"T1\",\"log\":\"copilot-1.log\",\"model\":\"m\"}}"
}

@test "v2.12.6: stop ferma il processo del task, lo registra e impedisce il rilancio" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	fake_worker copilot-fake
	run "$RELAY" stop T1
	[ "$status" -eq 0 ]
	! kill -0 "$WPID" 2>/dev/null || [ "$(awk '{print $3}' /proc/$WPID/stat)" = "Z" ]
	grep -q "task T1 interrotto dall'utente" "$RDIR/log"
	[ "$(python3 -c "import json;print('T1' in json.load(open('$RDIR/state.json'))['stopped'])")" = "True" ]
	run "$RELAY" strategy --json
	[[ $output == *"interrotto dall'utente"* ]]
	"$RELAY" tick
	sleep 0.5
	[ ! -e "$CALLS/copilot" ]
}

@test "v2.12.6: stop rifiuta un pid il cui cmdline non e' copilot" {
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	fake_worker altro-processo
	run "$RELAY" stop T1
	[ "$status" -eq 1 ]
	[[ $output == *"non e' un processo copilot"* ]]
	kill -0 "$WPID"
	kill "$WPID"
}

@test "v2.12.6: stop senza processo sul task esce con 1; id non valido con 2" {
	plan "| T1 | todo | -  | veloce | a | - | Task piccolo |"
	git commit -qam "piano"
	run "$RELAY" stop T1
	[ "$status" -eq 1 ]
	[[ $output == *"nessun processo"* ]]
	run "$RELAY" stop '../x'
	[ "$status" -eq 2 ]
}

@test "v2.12.6: restart toglie l'interruzione, scrive Riprendi: si e rilancia subito" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	fake_worker copilot-fake
	"$RELAY" stop T1
	run "$RELAY" restart T1
	[ "$status" -eq 0 ]
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	grep -q "task T1 riavviato dall'utente" "$RDIR/log"
	grep -q "Copilot avviato (task T1" "$RDIR/log"
	grep -q "^Riprendi:" "$RDIR/tasks/T1.md"
	[ "$(python3 -c "import json;print('T1' in json.load(open('$RDIR/state.json'))['stopped'])")" = "False" ]
}

@test "v2.13.0: Claude headless con opus solo per il lavoro frontier" {
	wake_state
	plan "| T1 | in-progress | -  | frontier | a | claude-code | Architettura |"
	git commit -qam "piano frontier"
	"$RELAY" tick
	grep -q -- "--permission-mode auto --model opus" "$CALLS/systemd-run"
}

@test "v2.14.0: revisione in due passi: standard al primo passo, frontier dopo una bocciatura" {
	wake_state
	plan "| T1 | review | standard | a | - | claude-code | Revisione |"
	git commit -qam "piano revisione"
	"$RELAY" tick
	grep -q -- "--permission-mode auto --model sonnet" "$CALLS/systemd-run"
	run python3 -c "import importlib.machinery as m,importlib.util as u;l=m.SourceFileLoader('r','$RELAY');s=u.spec_from_loader('r',l);r=u.module_from_spec(s);l.exec_module(r);print(r.review_tier('standard',0),r.review_tier('standard',1),r.review_tier('frontier',0))"
	[ "$output" = "standard frontier frontier" ]
}

@test "v2.14.1: agy sceglie i task assegnati a lui, mai quelli di altri engine, e li prende con claim" {
	agy_state
	usage 99
	agy 0.8
	plan "| T1 | todo | -  | standard | a | copilot | Di Copilot |
| T2 | todo | -  | standard | b | antigravity | Di agy |"
	git commit -qam "piano misto"
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/agy" ] && break; sleep 0.2; done
	grep -q -- "Task prioritario: T2\\. Prendilo con \`agents-coord claim <id> T2\`" "$CALLS/agy"
	! grep -q -- "Task prioritario: T1" "$CALLS/agy"
}

@test "v2.13.1: start avvia due task pronti in parallelo su Copilot e stop ferma solo il target" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Primo |
| T2 | todo | -  | veloce | b | copilot | Secondo |"
	git commit -qam "piano parallelo"
	run "$RELAY" start T1
	[ "$status" -eq 0 ]
	run "$RELAY" start T2
	[ "$status" -eq 0 ]
	grep -q "Copilot avviato (task T1" "$RDIR/log"
	grep -q "Copilot avviato (task T2" "$RDIR/log"
	[ "$(python3 -c "import json;d=json.load(open('$RDIR/state.json'))['copilot_logs'];print(sorted(d.keys()))")" = "['T1', 'T2']" ]
}

@test "v2.13.1: agy in headless approva gli strumenti; disattivabile con agy_skip_permissions=0" {
	agy_state
	usage 99
	agy 0.8
	printf 'agy_model=gemini-4-neon-high\n' >>"$RDIR/config"
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/agy" ] && break; sleep 0.2; done
	grep -q -- "--dangerously-skip-permissions" "$CALLS/agy"
}

@test "v2.13.1: con agy_skip_permissions=0 agy non riceve l'approvazione automatica" {
	agy_state
	usage 99
	agy 0.8
	printf 'agy_model=gemini-4-neon-high\nagy_skip_permissions=0\n' >>"$RDIR/config"
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/agy" ] && break; sleep 0.2; done
	! grep -q -- "--dangerously-skip-permissions" "$CALLS/agy"
}

@test "v2.17.1: start non blocca un task le cui dipendenze (elenco con virgole) sono done" {
	plan "| T1 | done | - | standard | a | - | Fatto |
| T2 | done | - | standard | b | - | Fatto |
| T3 | todo | T1, T2 | standard | c | - | Dipendente |"
	git commit -qam "piano"
	run "$RELAY" start T3
	[[ "$output" != *"bloccato da"* ]]
}

@test "v2.19: Copilot consente le varianti rtk degli stessi comandi, mai shell(rtk:*) e nega rtk bypass/proxy" {
	run python3 - "$RELAY" <<'EOS'
import sys, importlib.machinery, importlib.util
l = importlib.machinery.SourceFileLoader("ar", sys.argv[1])
m = importlib.util.module_from_spec(importlib.util.spec_from_loader("ar", l))
l.exec_module(m)
t = m.COPILOT_TOOLS
for c in ("git", "agents-coord", "agents-relay", "uv", "make", "gitleaks", "ls", "cat", "grep"):
    assert "shell(rtk %s:*)" % c in t, c
assert "shell(rtk:*)" not in t and "shell(rtk)" not in t
assert not any(x.startswith("shell(rtk bypass") or x.startswith("shell(rtk proxy") for x in t)
assert "shell(rtk bypass)" in m.COPILOT_DENY and "shell(rtk proxy)" in m.COPILOT_DENY
EOS
	[ "$status" -eq 0 ]
}

@test "v2.19.1: il demone avviato da un ambiente sporco non eredita variabili di sessione di Claude ne' segreti" {
	CLAUDECODE=1 CLAUDE_CODE_MESSAGING_TOKEN=t CLAUDE_CODE_MESSAGING_SOCKET=/s SSH_AUTH_SOCK=/x \
		ANTHROPIC_API_KEY=k GH_TOKEN=g DISPLAY=:0 hook s1 >/dev/null
	[ -s "$CALLS/setsid-envnames" ]
	! grep -Eq '^(CLAUDE.*|ANTHROPIC.*|SSH_AUTH_SOCK|GH_TOKEN|INVOCATION_ID)$' "$CALLS/setsid-envnames"
	grep -qx "DISPLAY" "$CALLS/setsid-envnames"
}

# v2.19.2: un claim attivo di agents-coord e' un task preso, anche con il branch ancora vuoto
claim_setup() { # claim_setup <eta-heartbeat-secondi>
	copilot_quota 80
	plan "| T2 | todo | - | veloce | b | copilot | Piccolo |"
	git commit -qam "piano"
	git branch agent/claude-code/T2
	session other-sess "$1"
	sed -i 's/^pid=.*/pid=-/' "$COMMON/agents/sessions/other-sess"
	mkdir -p "$COMMON/agents/locks"
	echo other-sess >"$COMMON/agents/locks/T2"
}

@test "v2.19.2: task todo con claim attivo di un'altra sessione e branch vuoto: non va a Copilot" {
	claim_setup 60
	"$RELAY" tick
	sleep 0.5
	[ ! -s "$CALLS/copilot" ]
}

@test "v2.19.2: con il claim scaduto il task con branch vuoto torna assegnabile a Copilot" {
	claim_setup 5000
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	[ -s "$CALLS/copilot" ]
}

@test "v2.19.2: start e restart rifiutano un task con claim attivo salvo --force" {
	claim_setup 60
	echo "wake_copilot=1" >>"$RDIR/config"
	run "$RELAY" start T2
	[ "$status" -eq 1 ]
	[[ $output == *"claim attivo"* ]]
	run "$RELAY" restart T2
	[ "$status" -eq 1 ]
	[[ $output == *"claim attivo"* ]]
	run "$RELAY" start T2 --force
	[[ $output != *"claim attivo"* ]]
}

# --- 2.27.0 ---

@test "v2.27: il prompt di Copilot vieta il prefisso rtk" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	"$RELAY" tick
	for _ in 1 2 3 4 5; do [ -s "$CALLS/copilot" ] && break; sleep 0.2; done
	grep -q "Non anteporre mai «rtk»" "$CALLS/copilot"
}

@test "v2.27: Copilot fermato da un comando negato senza modifiche non viene rilanciato" {
	copilot_quota 80
	plan "| T1 | todo | -  | veloce | a | copilot | Task piccolo |"
	git commit -qam "piano"
	mkdir -p "$RDIR"
	printf 'Denied, no one to approve shell command (rtk)\nChanges    +0 -0\n' >"$RDIR/copilot-1.log"
	set_state '{"holder":"claude-code","since":1,"copilot_logs":{"T1":"copilot-1.log"}}'
	"$RELAY" tick
	sleep 0.5
	[ ! -s "$CALLS/copilot" ]
	grep -q "comando negato senza alcuna modifica (task T1" "$RDIR/log"
}

@test "v2.27: agy non autenticato: la strategia dice di fare il login" {
	plan "| T1 | todo | -  | standard | a | - | Lavoro |"
	git commit -qam "piano"
	printf '#!/bin/sh\necho "Error: you are not logged in" >&2\nexit 1\n' >"$BATS_TEST_TMPDIR/agy-out"
	chmod +x "$BATS_TEST_TMPDIR/agy-out"
	AGENTS_RELAY_AGY="$BATS_TEST_TMPDIR/agy-out" usage 99
	AGENTS_RELAY_AGY="$BATS_TEST_TMPDIR/agy-out" run "$RELAY" strategy
	[[ "$output" == *"serve il login"* ]]
}

@test "v2.27: una marca di Antigravity smentita da agy usage viene tolta" {
	agy_state
	agy 0.8
	q="$HOME/.local/state/harness-skills/quota"
	mkdir -p "$q"
	echo $(($(date +%s) + 3600)) >"$q/antigravity__gemini-x"
	touch -d '1 hour ago' "$q/antigravity__gemini-x"
	"$RELAY" tick
	[ ! -e "$q/antigravity__gemini-x" ]
}

@test "v2.27: una marca messa a mano per giorni resta anche se agy usage ha quota" {
	agy_state
	agy 0.8
	q="$HOME/.local/state/harness-skills/quota"
	mkdir -p "$q"
	echo $(($(date +%s) + 5 * 86400)) >"$q/antigravity__gemini-x"
	touch -d '1 hour ago' "$q/antigravity__gemini-x"
	"$RELAY" tick
	[ -e "$q/antigravity__gemini-x" ]
}

@test "v2.27: un task rinviato non e' tra le revisioni e start lo rifiuta" {
	plan "| T1 | rinviato | -  | standard | a | - | Social |"
	git commit -qam "piano"
	git checkout -q -b agent/claude-code/T1
	sed -i 's/| rinviato |/| review |/' .agents/PLAN.md
	git commit -qam "lavoro"
	git checkout -q main
	run "$RELAY" strategy
	[[ "$output" != *"T1"* ]]
	run "$RELAY" start T1
	[ "$status" -eq 1 ]
	[[ "$output" == *"rinviato"* ]]
}
