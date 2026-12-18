SHELL := /bin/bash
SCRIPTS := install.sh bin/agents-coord

.PHONY: check lint test secrets install install-check uninstall vscode vscode-install

## Tutti i controlli da eseguire prima di un commit
check: lint test secrets

lint:
	shellcheck -x $(SCRIPTS)
	bash -n $(SCRIPTS)
	PYTHONPYCACHEPREFIX=$$(mktemp -d) python3 -m py_compile bin/agents-relay
	@if command -v ruff >/dev/null; then ruff check bin/agents-relay; else echo "ruff non installato: salto"; fi

test:
	bats tests/

secrets:
	gitleaks dir --no-banner --redact .
	@if git rev-parse --verify -q HEAD >/dev/null; then gitleaks git --no-banner --redact .; fi

install:
	./install.sh

install-check:
	./install.sh --check

uninstall:
	./install.sh --uninstall

## Estensione VS Code (sola lettura): dipendenze, test e pacchetto .vsix
vscode:
	cd vscode/harness-relay && npm ci && npm test && npm run package

vscode-install:
	code --install-extension vscode/harness-relay/harness-relay-$$(node -p "require('./vscode/harness-relay/package.json').version").vsix --force
