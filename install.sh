#!/usr/bin/env bash
# Installa le regole globali harness-skills negli harness di questa macchina.
#
#   ./install.sh               installa o aggiorna
#   ./install.sh --check       segnala le differenze senza scrivere (exit 1 se ce ne sono)
#   ./install.sh --uninstall   rimuove blocchi e collegamenti (i backup restano)
#   ./install.sh --with-rtk    installa anche gli hook di RTK negli harness
#
# Le regole sono copiate in un blocco delimitato da marcatori: il resto di ogni file
# resta com'è. Prima della prima modifica di un file esistente ne viene fatto un backup.
set -euo pipefail

ROOT=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
RULES="$ROOT/rules/AGENTS.md"
VERSION=$(cat "$ROOT/VERSION")

MD_BEGIN="<!-- harness-skills:begin -->"
MD_END="<!-- harness-skills:end -->"
SH_BEGIN="# harness-skills:begin"
SH_END="# harness-skills:end"

DATA_LINK="${XDG_DATA_HOME:-$HOME/.local/share}/harness-skills"
# Nomi precedenti (fino alla 2.20.x il progetto si chiamava c3p0-rules / c3p0-skills): si migrano.
OLD_MD_BEGIN="<!-- c3p0-rules:begin -->"
OLD_MD_END="<!-- c3p0-rules:end -->"
OLD_SH_BEGIN="# c3p0-rules:begin"
OLD_SH_END="# c3p0-rules:end"
OLD_DATA_LINK="${XDG_DATA_HOME:-$HOME/.local/share}/c3p0-rules"
OLD_STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/c3p0-rules"
NEW_STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/harness-skills"
OLD_CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/c3p0"
NEW_CONFIG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/harness-skills"
BIN_LINK="$HOME/.local/bin/agents-coord"
RELAY_LINK="$HOME/.local/bin/agents-relay"

MD_TARGETS=(
	"${CLAUDE_CONFIG_DIR:-$HOME/.claude}/CLAUDE.md"   # Claude Code
	"${CODEX_HOME:-$HOME/.codex}/AGENTS.md"           # Codex
	"$HOME/.gemini/GEMINI.md"                         # Antigravity e Gemini CLI
	"$HOME/.copilot/copilot-instructions.md"          # GitHub Copilot CLI
)

MODE=install
WITH_RTK=0
for arg in "$@"; do
	case $arg in
	--check) MODE=check ;;
	--uninstall) MODE=uninstall ;;
	--with-rtk) WITH_RTK=1 ;;
	-h | --help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
	*) echo "opzione sconosciuta: $arg" >&2; exit 2 ;;
	esac
done

DRIFT=0
TMPD=$(mktemp -d)
trap 'rm -rf "$TMPD"' EXIT

say() { printf '%s\n' "$*"; }

global_ignore_file() {
	local f
	f=$(git config --global --get core.excludesFile 2>/dev/null || true)
	[[ -n $f ]] || f="${XDG_CONFIG_HOME:-$HOME/.config}/git/ignore"
	printf '%s' "${f/#\~/$HOME}"
}

md_block() {
	printf '%s\n' "$MD_BEGIN"
	printf '<!-- Gestito da harness-skills v%s (%s/install.sh). Non modificare qui: modifica il repository e reinstalla. -->\n' "$VERSION" "$ROOT"
	cat "$RULES"
	printf '%s\n' "$MD_END"
}

ignore_block() {
	printf '%s\n' "$SH_BEGIN"
	printf '# Gestito da harness-skills v%s: file del sistema operativo e degli editor.\n' "$VERSION"
	printf '%s\n' '*.swp' '*~' '.DS_Store' '.history/' '.idea/' 'Thumbs.db'
	printf '%s\n' "$SH_END"
}

# render <file> <begin> <end> <blocco|""> : stampa il file con il blocco sostituito,
# aggiunto in fondo o (blocco vuoto) rimosso.
render() {
	local file=$1 begin=$2 end=$3 block=$4 src=/dev/null
	[[ -f $file ]] && src=$file
	awk -v b="$begin" -v e="$end" -v f="$block" '
		BEGIN { if (f != "") while ((getline l < f) > 0) blk = blk l "\n" }
		$0 == b { printf "%s", blk; found = 1; skip = 1; next }
		skip && $0 == e { skip = 0; next }
		skip { next }
		{ print }
		END {
			if (!found && blk != "") { if (NR > 0) print ""; printf "%s", blk }
		}' "$src" | if [[ -z $block ]]; then
		# senza blocco: elimina le righe vuote finali lasciate dalla rimozione
		sed -e ':a' -e '/^\n*$/{$d;N;ba' -e '}'
	else
		cat
	fi
}

# apply <file> <begin> <end> <blocco|"">
apply() {
	local file=$1 begin=$2 end=$3 block=$4 out real
	real=$file
	[[ -L $file ]] && real=$(readlink -f "$file")
	# in disinstallazione si toccano solo i file che contengono il blocco
	if [[ -z $block ]] && ! grep -qxF "$begin" "$real" 2>/dev/null; then
		return 0
	fi
	out="$TMPD/out"
	render "$real" "$begin" "$end" "$block" >"$out"

	if [[ -f $real ]] && cmp -s "$out" "$real"; then
		say "  invariato:  $file"
		return 0
	fi
	if [[ ! -f $real && ! -s $out ]]; then
		return 0
	fi
	if [[ $MODE == check ]]; then
		say "  DA AGGIORNARE: $file"
		DRIFT=1
		return 0
	fi
	mkdir -p "$(dirname "$real")"
	if [[ -f $real ]] && ! grep -qxF "$begin" "$real" && [[ $MODE == install ]]; then
		cp -p "$real" "$real.harness-backup-$(date +%Y%m%d%H%M%S)"
		say "  backup:     $real.harness-backup-*"
	fi
	if [[ ! -s $out && $MODE == uninstall ]]; then
		rm -f "$real"
		say "  rimosso:    $file"
		return 0
	fi
	if [[ -f $real ]]; then
		cat "$out" >"$real.harness-tmp" && chmod --reference="$real" "$real.harness-tmp"
		mv -f "$real.harness-tmp" "$real"
	else
		cp "$out" "$real"
	fi
	say "  aggiornato: $file"
}

# link <destinazione> <collegamento>
link() {
	local target=$1 lnk=$2
	if [[ -L $lnk && $(readlink "$lnk") == "$target" ]]; then
		if [[ $MODE == uninstall ]]; then
			rm -f "$lnk"
			say "  rimosso:    $lnk"
		else
			say "  invariato:  $lnk"
		fi
		return 0
	fi
	[[ $MODE == uninstall ]] && return 0
	if [[ -e $lnk && ! -L $lnk ]]; then
		say "  ERRORE: $lnk esiste e non è un collegamento: non lo tocco" >&2
		DRIFT=1
		return 0
	fi
	if [[ $MODE == check ]]; then
		say "  DA AGGIORNARE: $lnk"
		DRIFT=1
		return 0
	fi
	mkdir -p "$(dirname "$lnk")"
	ln -sfn "$target" "$lnk"
	say "  collegato:  $lnk -> $target"
}

check_prereqs() {
	local t missing=()
	for t in git gh gitleaks rtk shellcheck bats docker; do
		command -v "$t" >/dev/null || missing+=("$t")
	done
	if ((${#missing[@]})); then
		say "Strumenti mancanti: ${missing[*]} (vedi README, sezione Prerequisiti)"
	fi
	if [[ -z $(git config --global user.email || true) ]]; then
		say "Attenzione: git user.email non configurato (regola 12)."
	fi
}

setup_rtk() {
	command -v rtk >/dev/null || { say "rtk non installato: salto gli hook RTK"; return 0; }
	say "Hook RTK:"
	rtk init -g --auto-patch </dev/null
	rtk init -g --codex </dev/null
	rtk init -g --auto-patch --gemini </dev/null
	rtk init -g --auto-patch --copilot </dev/null
	rtk init -g --auto-patch --agent antigravity </dev/null
}

say "harness-skills v$VERSION: $MODE"
[[ $MODE == install ]] && check_prereqs
if ((WITH_RTK)) && [[ $MODE == install ]]; then
	setup_rtk
fi

# migrate_legacy: porta ai nomi attuali i blocchi gestiti, i collegamenti e le cartelle di stato
# delle installazioni precedenti. Idempotente: senza tracce del vecchio nome non fa nulla.
migrate_legacy() {
	local f real
	for f in "${MD_TARGETS[@]}" "$(global_ignore_file)"; do
		real=$f
		[[ -L $f ]] && real=$(readlink -f "$f")
		[[ -f $real ]] || continue
		if grep -qxF -e "$OLD_MD_BEGIN" -e "$OLD_SH_BEGIN" "$real" 2>/dev/null; then
			if [[ $MODE == check ]]; then
				say "  DA MIGRARE: $f (marcatori c3p0-rules)"
				DRIFT=1
				continue
			fi
			sed -i \
				-e "s|^$OLD_MD_BEGIN\$|$MD_BEGIN|" -e "s|^$OLD_MD_END\$|$MD_END|" \
				-e "s|^$OLD_SH_BEGIN\$|$SH_BEGIN|" -e "s|^$OLD_SH_END\$|$SH_END|" "$real"
			say "  migrato:    $f (marcatori)"
		fi
	done
	if [[ $MODE == install ]]; then
		# compatibilità: il vecchio percorso resta un collegamento alla nuova radice
		if [[ -L $OLD_DATA_LINK ]]; then
			ln -sfn "$ROOT" "$OLD_DATA_LINK"
			say "  compat:     $OLD_DATA_LINK -> $ROOT"
		fi
		if [[ -d $OLD_STATE_DIR && ! -e $NEW_STATE_DIR ]]; then
			mkdir -p "$(dirname "$NEW_STATE_DIR")" && mv "$OLD_STATE_DIR" "$NEW_STATE_DIR"
			say "  migrato:    $OLD_STATE_DIR -> $NEW_STATE_DIR"
		fi
		if [[ -d $OLD_CONFIG_DIR && ! -e $NEW_CONFIG_DIR ]]; then
			mkdir -p "$(dirname "$NEW_CONFIG_DIR")" && mv "$OLD_CONFIG_DIR" "$NEW_CONFIG_DIR"
			say "  migrato:    $OLD_CONFIG_DIR -> $NEW_CONFIG_DIR"
		fi
	elif [[ $MODE == uninstall && -L $OLD_DATA_LINK ]]; then
		rm -f "$OLD_DATA_LINK"
		say "  rimosso:    $OLD_DATA_LINK"
	fi
	return 0
}

say "Migrazione dai nomi precedenti:"
migrate_legacy

# La tabella dei modelli è personale: se manca la si crea dal modello del repository.
say "Tabella dei modelli personale:"
if [[ -f $NEW_CONFIG_DIR/models.md ]]; then
	say "  invariato:  $NEW_CONFIG_DIR/models.md"
elif [[ $MODE == install ]]; then
	mkdir -p "$NEW_CONFIG_DIR" && cp "$ROOT/rules/models.md" "$NEW_CONFIG_DIR/models.md"
	say "  creato:     $NEW_CONFIG_DIR/models.md (da rules/models.md: compila le righe del tuo piano)"
else
	say "  assente:    $NEW_CONFIG_DIR/models.md (si crea con l'installazione)"
fi

say "Collegamenti:"
link "$ROOT" "$DATA_LINK"
link "$ROOT/bin/agents-coord" "$BIN_LINK"
link "$ROOT/bin/agents-relay" "$RELAY_LINK"

# v2.10.0: autoavvio al login del demone del relay (regola 8), idempotente
autostart() {
	local f="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/agents-relay.desktop"
	case $MODE in
	install) "$ROOT/bin/agents-relay" install-autostart ;;
	check)
		if [[ ! -f $f ]]; then
			say "  DA AGGIORNARE: $f"
			DRIFT=1
		else
			say "  invariato:  $f"
		fi
		;;
	uninstall)
		if [[ -f $f ]]; then
			rm -f "$f"
			say "  rimosso:    $f"
		fi
		;;
	esac
}

say "Autoavvio del demone del relay:"
autostart

say "Regole negli harness:"
block_file=""
if [[ $MODE != uninstall ]]; then
	block_file="$TMPD/md_block"
	md_block >"$block_file"
fi
for t in "${MD_TARGETS[@]}"; do
	apply "$t" "$MD_BEGIN" "$MD_END" "$block_file"
done

say "Ignore globale di git:"
ign_file=""
if [[ $MODE != uninstall ]]; then
	ign_file="$TMPD/ignore_block"
	ignore_block >"$ign_file"
fi
apply "$(global_ignore_file)" "$SH_BEGIN" "$SH_END" "$ign_file"

if [[ $MODE == check ]] && ((DRIFT)); then
	exit 1
fi
exit 0
