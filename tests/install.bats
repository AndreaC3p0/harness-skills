#!/usr/bin/env bats
# Test di install.sh con una HOME temporanea.

setup() {
	ROOT="$(cd "$BATS_TEST_DIRNAME/.." && pwd)"
	export HOME="$BATS_TEST_TMPDIR/home"
	export GIT_CONFIG_NOSYSTEM=1
	unset CLAUDE_CONFIG_DIR CODEX_HOME XDG_CONFIG_HOME XDG_DATA_HOME
	mkdir -p "$HOME"
	TARGETS=(
		"$HOME/.claude/CLAUDE.md"
		"$HOME/.codex/AGENTS.md"
		"$HOME/.gemini/GEMINI.md"
		"$HOME/.copilot/copilot-instructions.md"
	)
}

@test "installazione da zero: regole, collegamenti e ignore globale" {
	run "$ROOT/install.sh"
	[ "$status" -eq 0 ]
	for t in "${TARGETS[@]}"; do
		grep -qxF "<!-- harness-skills:begin -->" "$t"
		grep -q "Sicurezza by design" "$t"
	done
	[ "$(readlink "$HOME/.local/share/harness-skills")" = "$ROOT" ]
	[ "$(readlink "$HOME/.local/bin/agents-coord")" = "$ROOT/bin/agents-coord" ]
	[ "$(readlink "$HOME/.local/bin/agents-relay")" = "$ROOT/bin/agents-relay" ]
	grep -qxF ".DS_Store" "$HOME/.config/git/ignore"
	grep -q "agents-relay daemon" "$HOME/.config/autostart/agents-relay.desktop"
}

@test "reinstallazione idempotente: un solo blocco per file" {
	"$ROOT/install.sh"
	run "$ROOT/install.sh"
	[ "$status" -eq 0 ]
	[[ $output != *"aggiornato:"* ]]
	for t in "${TARGETS[@]}"; do
		[ "$(grep -cxF "<!-- harness-skills:begin -->" "$t")" -eq 1 ]
	done
}

@test "il contenuto esistente resta e viene fatto un backup" {
	mkdir -p "$HOME/.claude"
	printf '# Mie regole\n- usa tab\n' >"$HOME/.claude/CLAUDE.md"
	"$ROOT/install.sh"
	head -n1 "$HOME/.claude/CLAUDE.md" | grep -qx "# Mie regole"
	grep -qx -- "- usa tab" "$HOME/.claude/CLAUDE.md"
	ls "$HOME/.claude/"CLAUDE.md.harness-backup-* >/dev/null
}

@test "--check: 0 se allineato, 1 se un file è stato modificato" {
	"$ROOT/install.sh"
	run "$ROOT/install.sh" --check
	[ "$status" -eq 0 ]
	sed -i 's/Sicurezza by design/Sicurezza dopo/' "$HOME/.codex/AGENTS.md"
	run "$ROOT/install.sh" --check
	[ "$status" -eq 1 ]
	[[ $output == *"DA AGGIORNARE: $HOME/.codex/AGENTS.md"* ]]
}

@test "--check non scrive nulla" {
	run "$ROOT/install.sh" --check
	[ "$status" -eq 1 ]
	[ ! -e "$HOME/.claude/CLAUDE.md" ]
	[ ! -e "$HOME/.local/share/harness-skills" ]
}

@test "--uninstall rimuove solo ciò che ha aggiunto" {
	mkdir -p "$HOME/.claude"
	printf '# Mie regole\n' >"$HOME/.claude/CLAUDE.md"
	"$ROOT/install.sh"
	run "$ROOT/install.sh" --uninstall
	[ "$status" -eq 0 ]
	[ "$(cat "$HOME/.claude/CLAUDE.md")" = "# Mie regole" ]
	[ ! -e "$HOME/.codex/AGENTS.md" ]
	[ ! -e "$HOME/.local/share/harness-skills" ]
	[ ! -e "$HOME/.local/bin/agents-coord" ]
	[ ! -e "$HOME/.local/bin/agents-relay" ]
	[ ! -e "$HOME/.config/autostart/agents-relay.desktop" ]
	! grep -q "harness-skills" "$HOME/.config/git/ignore" 2>/dev/null
}

@test "non sovrascrive un file reale al posto di un collegamento" {
	mkdir -p "$HOME/.local/share/harness-skills"
	run "$ROOT/install.sh"
	[[ $output == *"non è un collegamento"* ]]
	[ -d "$HOME/.local/share/harness-skills" ] && [ ! -L "$HOME/.local/share/harness-skills" ]
}

@test "migrazione dai nomi c3p0-rules: marcatori, collegamento di compatibilità e cartelle di stato" {
	mkdir -p "$HOME/.claude" "$HOME/.local/state/c3p0-rules/quota" "$HOME/.config/c3p0" "$HOME/.config/git"
	printf '# Mie regole\n\n<!-- c3p0-rules:begin -->\nvecchio blocco\n<!-- c3p0-rules:end -->\n' >"$HOME/.claude/CLAUDE.md"
	printf '# c3p0-rules:begin\n*.old\n# c3p0-rules:end\n' >"$HOME/.config/git/ignore"
	printf 'x' >"$HOME/.local/state/c3p0-rules/quota/claude"
	printf 'k' >"$HOME/.config/c3p0/omniroute-copilot.key"
	mkdir -p "$HOME/.local/share" && ln -s "$BATS_TEST_TMPDIR/vecchia-radice" "$HOME/.local/share/c3p0-rules"
	run "$ROOT/install.sh"
	[ "$status" -eq 0 ]
	[ "$(grep -c "begin -->" "$HOME/.claude/CLAUDE.md")" -eq 1 ]
	[ "$(grep -cxF "<!-- harness-skills:begin -->" "$HOME/.claude/CLAUDE.md")" -eq 1 ]
	! grep -q "vecchio blocco" "$HOME/.claude/CLAUDE.md"
	head -n1 "$HOME/.claude/CLAUDE.md" | grep -qx "# Mie regole"
	[ "$(grep -cxF "# harness-skills:begin" "$HOME/.config/git/ignore")" -eq 1 ]
	! grep -qxF "*.old" "$HOME/.config/git/ignore"
	[ "$(readlink "$HOME/.local/share/c3p0-rules")" = "$ROOT" ]
	[ -f "$HOME/.local/state/harness-skills/quota/claude" ]
	[ -f "$HOME/.config/harness-skills/omniroute-copilot.key" ]
	[ ! -e "$HOME/.local/state/c3p0-rules" ]
	run "$ROOT/install.sh" --check
	[ "$status" -eq 0 ]
}

@test "la tabella dei modelli personale viene creata dal modello e non sovrascritta" {
	run "$ROOT/install.sh"
	[ "$status" -eq 0 ]
	cmp -s "$ROOT/rules/models.md" "$HOME/.config/harness-skills/models.md"
	printf '\n# mie righe\n' >>"$HOME/.config/harness-skills/models.md"
	run "$ROOT/install.sh"
	[ "$status" -eq 0 ]
	grep -qx "# mie righe" "$HOME/.config/harness-skills/models.md"
}
