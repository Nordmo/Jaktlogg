#!/bin/bash
# Alle sjekker, billigst først. Stopper ved første feil.
# Uten argument kjøres alt. CI deler opp for å bli raskere: «regler» er alt unntatt Playwright, som kjøres i deler med
# scripts/testdel.js.
set -euo pipefail
cd "$(dirname "$0")/.."

del="${1:-alt}"
case "$del" in alt|regler) ;; *) echo "Bruk: bash scripts/check.sh [regler]" >&2; exit 1 ;; esac

step() { printf '\n▶ %s\n' "$1"; }

step "Prosjektregler"
node scripts/repo-rules.js

step "Lint (ESLint)"
npx eslint .

step "Hemmeligheter (gitleaks)"
if ! command -v gitleaks >/dev/null; then
  echo "gitleaks mangler. Installer med: brew install gitleaks" >&2; exit 1
fi
gitleaks git --no-banner --redact .
gitleaks dir --no-banner --redact .

step "Sårbarheter i avhengigheter (npm audit)"
npm audit --audit-level=high

if [ "$del" = alt ]; then
  step "Ende-til-ende (Playwright)"
  npx playwright test
fi

printf '\n✔ Alle sjekker er grønne\n'
