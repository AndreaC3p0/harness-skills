#!/usr/bin/env bash
# Installs the global harness-skills rules into the harnesses on this machine.
#
#   ./install.sh               install or update
#   ./install.sh --check       report differences without writing (exit 1 if there are any)
#   ./install.sh --uninstall   remove blocks and links (backups are kept)
#   ./install.sh --with-rtk    also install the RTK hooks in the harnesses
#
# The rules are copied into a block delimited by markers: the rest of each file is left
# as it is. Before the first change to an existing file, a backup of it is made.
set -euo pipefail

ROOT=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
RULES="$ROOT/rules/AGENTS.md"
VERSION=$(cat "$ROOT/VERSION")

MD_BEGIN="<!-- harness-skills:begin -->"
MD_END="<!-- harness-skills:end -->"
SH_BEGIN="# harness-skills:begin"
SH_END="# harness-skills:end"

DATA_LINK="${XDG_DATA_HOME:-$HOME/.local/share}/harness-skills"
# Previous names (up to 2.20.x the project was called c3p0-rules / c3p0-skills): they are migrated.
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
	"$HOME/.gemini/GEMINI.md"                         # Antigravity and Gemini CLI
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
	*) echo "unknown option: $arg" >&2; exit 2 ;;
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
	printf '<!-- Managed by harness-skills v%s (%s/install.sh). Do not edit here: edit the repository and reinstall. -->\n' "$VERSION" "$ROOT"
	cat "$RULES"
	printf '%s\n' "$MD_END"
}

ignore_block() {
	printf '%s\n' "$SH_BEGIN"
	printf '# Managed by harness-skills v%s: operating system and editor files.\n' "$VERSION"
	printf '%s\n' '*.swp' '*~' '.DS_Store' '.history/' '.idea/' 'Thumbs.db'
	printf '%s\n' "$SH_END"
}

# render <file> <begin> <end> <block|""> : prints the file with the block replaced,
# appended at the end or (empty block) removed.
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
		# no block: drop the trailing blank lines left by the removal
		sed -e ':a' -e '/^\n*$/{$d;N;ba' -e '}'
	else
		cat
	fi
}

# apply <file> <begin> <end> <block|"">
apply() {
	local file=$1 begin=$2 end=$3 block=$4 out real
	real=$file
	[[ -L $file ]] && real=$(readlink -f "$file")
	# when uninstalling, only files that contain the block are touched
	if [[ -z $block ]] && ! grep -qxF "$begin" "$real" 2>/dev/null; then
		return 0
	fi
	out="$TMPD/out"
	render "$real" "$begin" "$end" "$block" >"$out"

	if [[ -f $real ]] && cmp -s "$out" "$real"; then
		say "  unchanged:  $file"
		return 0
	fi
	if [[ ! -f $real && ! -s $out ]]; then
		return 0
	fi
	if [[ $MODE == check ]]; then
		say "  NEEDS UPDATE: $file"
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
		say "  removed:    $file"
		return 0
	fi
	if [[ -f $real ]]; then
		cat "$out" >"$real.harness-tmp" && chmod --reference="$real" "$real.harness-tmp"
		mv -f "$real.harness-tmp" "$real"
	else
		cp "$out" "$real"
	fi
	say "  updated:    $file"
}

# link <target> <link>
link() {
	local target=$1 lnk=$2
	if [[ -L $lnk && $(readlink "$lnk") == "$target" ]]; then
		if [[ $MODE == uninstall ]]; then
			rm -f "$lnk"
			say "  removed:    $lnk"
		else
			say "  unchanged:  $lnk"
		fi
		return 0
	fi
	[[ $MODE == uninstall ]] && return 0
	if [[ -e $lnk && ! -L $lnk ]]; then
		say "  ERROR: $lnk exists and is not a symlink: leaving it alone" >&2
		DRIFT=1
		return 0
	fi
	if [[ $MODE == check ]]; then
		say "  NEEDS UPDATE: $lnk"
		DRIFT=1
		return 0
	fi
	mkdir -p "$(dirname "$lnk")"
	ln -sfn "$target" "$lnk"
	say "  linked:     $lnk -> $target"
}

check_prereqs() {
	local t missing=()
	for t in git gh gitleaks rtk shellcheck bats docker; do
		command -v "$t" >/dev/null || missing+=("$t")
	done
	if ((${#missing[@]})); then
		say "Missing tools: ${missing[*]} (see the README, Prerequisites section)"
	fi
	if [[ -z $(git config --global user.email || true) ]]; then
		say "Warning: git user.email is not configured (rule 12)."
	fi
}

setup_rtk() {
	command -v rtk >/dev/null || { say "rtk not installed: skipping the RTK hooks"; return 0; }
	say "RTK hooks:"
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

# migrate_legacy: brings the managed blocks, links and state folders of previous installs
# to the current names. Idempotent: without traces of the old name it does nothing.
migrate_legacy() {
	local f real
	for f in "${MD_TARGETS[@]}" "$(global_ignore_file)"; do
		real=$f
		[[ -L $f ]] && real=$(readlink -f "$f")
		[[ -f $real ]] || continue
		if grep -qxF -e "$OLD_MD_BEGIN" -e "$OLD_SH_BEGIN" "$real" 2>/dev/null; then
			if [[ $MODE == check ]]; then
				say "  NEEDS MIGRATION: $f (c3p0-rules markers)"
				DRIFT=1
				continue
			fi
			sed -i \
				-e "s|^$OLD_MD_BEGIN\$|$MD_BEGIN|" -e "s|^$OLD_MD_END\$|$MD_END|" \
				-e "s|^$OLD_SH_BEGIN\$|$SH_BEGIN|" -e "s|^$OLD_SH_END\$|$SH_END|" "$real"
			say "  migrated:   $f (markers)"
		fi
	done
	if [[ $MODE == install ]]; then
		# compatibility: the old path remains a link to the new root
		if [[ -L $OLD_DATA_LINK ]]; then
			ln -sfn "$ROOT" "$OLD_DATA_LINK"
			say "  compat:     $OLD_DATA_LINK -> $ROOT"
		fi
		if [[ -d $OLD_STATE_DIR && ! -e $NEW_STATE_DIR ]]; then
			mkdir -p "$(dirname "$NEW_STATE_DIR")" && mv "$OLD_STATE_DIR" "$NEW_STATE_DIR"
			say "  migrated:   $OLD_STATE_DIR -> $NEW_STATE_DIR"
		fi
		if [[ -d $OLD_CONFIG_DIR && ! -e $NEW_CONFIG_DIR ]]; then
			mkdir -p "$(dirname "$NEW_CONFIG_DIR")" && mv "$OLD_CONFIG_DIR" "$NEW_CONFIG_DIR"
			say "  migrated:   $OLD_CONFIG_DIR -> $NEW_CONFIG_DIR"
		fi
	elif [[ $MODE == uninstall && -L $OLD_DATA_LINK ]]; then
		rm -f "$OLD_DATA_LINK"
		say "  removed:    $OLD_DATA_LINK"
	fi
	return 0
}

say "Migration from previous names:"
migrate_legacy

# The model table is personal: if missing, it is created from the repository template.
say "Personal model table:"
if [[ -f $NEW_CONFIG_DIR/models.md ]]; then
	say "  unchanged:  $NEW_CONFIG_DIR/models.md"
elif [[ $MODE == install ]]; then
	mkdir -p "$NEW_CONFIG_DIR" && cp "$ROOT/rules/models.md" "$NEW_CONFIG_DIR/models.md"
	say "  created:    $NEW_CONFIG_DIR/models.md (from rules/models.md: fill in the rows for your plan)"
else
	say "  missing:    $NEW_CONFIG_DIR/models.md (created on install)"
fi

say "Links:"
link "$ROOT" "$DATA_LINK"
link "$ROOT/bin/agents-coord" "$BIN_LINK"
link "$ROOT/bin/agents-relay" "$RELAY_LINK"

# v2.10.0: autostart of the relay daemon at login (rule 8), idempotent
autostart() {
	local f="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/agents-relay.desktop"
	case $MODE in
	install) "$ROOT/bin/agents-relay" install-autostart ;;
	check)
		if [[ ! -f $f ]]; then
			say "  NEEDS UPDATE: $f"
			DRIFT=1
		else
			say "  unchanged:  $f"
		fi
		;;
	uninstall)
		if [[ -f $f ]]; then
			rm -f "$f"
			say "  removed:    $f"
		fi
		;;
	esac
}

say "Relay daemon autostart:"
autostart

say "Rules in the harnesses:"
block_file=""
if [[ $MODE != uninstall ]]; then
	block_file="$TMPD/md_block"
	md_block >"$block_file"
fi
for t in "${MD_TARGETS[@]}"; do
	apply "$t" "$MD_BEGIN" "$MD_END" "$block_file"
done

say "Global git ignore:"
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
