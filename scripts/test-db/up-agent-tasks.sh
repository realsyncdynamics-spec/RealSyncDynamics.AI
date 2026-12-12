#!/usr/bin/env bash
# Entwurf, getrennt von der Freigabesperre.
# Legt nur eine Wegwerfdatenbank an. Ändert keine historische Migration.
# Ersetzt scripts/test-db/up.sh nicht.
#
# up.sh lädt die Aufgabenkette nicht. Dieses Skript lädt die vorhandene
# Reihenfolge, die move_agent_task braucht, und gleicht die Rolle über die
# bereits auf main liegende Datei 20260622000000 ab.
# Der Check bleibt owner, admin, dpo, editor, viewer_auditor.
# member und viewer werden nicht ergänzt.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_NAME="${TEST_DB_NAME:-rsd_agent_tasks_$(date +%s)}"
DB_HOST="${TEST_DB_HOST:-127.0.0.1}"
DB_PORT="${TEST_DB_PORT:-5432}"

FILES=(
  "$ROOT/scripts/test-db/bootstrap.sql"
  "$ROOT/supabase/migrations/20260622000000_fix_memberships_role_check_name.sql"
  "$ROOT/supabase/migrations/20260526000000_agent_os_substrate.sql"
  "$ROOT/supabase/migrations/20260528000000_planning_agent.sql"
  "$ROOT/supabase/migrations/20261030140000_agent_task_coordination.sql"
)

for f in "${FILES[@]}"; do
  [[ -f "$f" ]] || { echo "FATAL: fehlt $f" >&2; exit 1; }
done

sudo -u postgres psql -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$DB_NAME\";" >/dev/null
sudo -u postgres psql -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$DB_NAME\";" >/dev/null
for f in "${FILES[@]}"; do
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "$DB_NAME" -f "$f" >/dev/null
done

# Bewusst nicht in dieser Kette:
# 20260705180000_autonomous_agents_core.sql braucht compliance_gaps und evidence_items.
# 20261118190317_revoke_anon_secdef_triggers.sql widerruft Funktionen, die hier fehlen.
# Die Freigabesperre ist ein eigenes Arbeitspaket und wird hier nicht angewendet.

echo "postgresql://postgres@${DB_HOST}:${DB_PORT}/${DB_NAME}"
