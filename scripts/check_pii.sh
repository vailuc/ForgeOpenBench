#!/bin/bash
# Manual PII check — run before push if you bypassed the pre-commit hook.
# Patterns live in .pii-patterns.local (gitignored, never committed) — a
# scrub-list published is a scrub-list defeated: it documents exactly what
# the operator considers sensitive. Create your local file as a single
# grep-alternation line, e.g.:  name-or-handle|/home/username|AA:BB:CC:DD:EE:FF|device-nickname
PF=".pii-patterns.local"
if [ ! -f "$PF" ]; then
    echo "ERROR: $PF missing — the check cannot run without local patterns."
    echo "Create it (one grep-alternation line) and keep it out of git."
    exit 2
fi
PATTERNS=$(cat "$PF")
if grep -rni "$PATTERNS" \
    --include="*.py" --include="*.ts" --include="*.tsx" --include="*.sh" --include="*.md" \
    --include="*.json" --include="*.html" --include="*.css" \
    --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.venv \
    --exclude="check_pii.sh" .; then
    echo ""
    echo "WARNING: Potential PII found in working tree."
    exit 1
fi
echo "OK: No PII detected."
