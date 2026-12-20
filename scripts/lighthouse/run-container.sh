#!/usr/bin/env bash
set -euo pipefail

app_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
profile="${1:-desktop}"
if [[ "$#" -gt 1 || ( "$profile" != desktop && "$profile" != mobile ) ]]; then
  echo 'Verwendung: run-container.sh [desktop|mobile]' >&2
  exit 2
fi
config="$app_root/lighthouserc.json"
[[ "$profile" != mobile ]] || config="$app_root/lighthouserc-mobile.json"
[[ -f "$config" ]] || { echo "Konfiguration fehlt: $config" >&2; exit 1; }
report_root="$app_root/.lighthouseci/$profile"
if ! mkdir -p "$report_root"; then
  echo 'Reportordner nicht beschreibbar. Container mit der UID/GID des Hosts starten.' >&2
  exit 1
fi
report_dir="$(mktemp -d "$report_root/run-XXXXXXXX")"
work_dir="$(mktemp -d)"
preview_pid=''

cleanup() {
  local status=$?
  trap - EXIT
  if [[ -n "$preview_pid" ]]; then
    kill "$preview_pid" 2>/dev/null || :
    wait "$preview_pid" 2>/dev/null || :
  fi
  if [[ -d "$work_dir/.lighthouseci" ]]; then
    if ! cp -R "$work_dir/.lighthouseci" "$report_dir/raw"; then
      echo 'Rohreports konnten nicht gesichert werden.' >&2
      [[ "$status" -ne 0 ]] || status=1
    fi
  fi
  rm -rf -- "$work_dir"
  echo "Reports: $report_dir"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Serve the built output from a writable CWD. Loading the source Vite config
# would try to write bundled config files into root-owned node_modules.
cd -- "$work_dir"
node "$app_root/node_modules/vite/bin/vite.js" preview \
  --outDir "$app_root/dist" --host 0.0.0.0 --port 4173 --strictPort \
  > "$report_dir/preview-server.log" 2>&1 &
preview_pid=$!
ready=false
for ((attempt=0; attempt<60; attempt++)); do
  if ! kill -0 "$preview_pid" 2>/dev/null; then
    echo 'Vorschau-Server wurde vorzeitig beendet.' >&2
    cat "$report_dir/preview-server.log" >&2
    exit 1
  fi
  if curl --fail --silent --connect-timeout 1 --max-time 2 http://127.0.0.1:4173/ > /dev/null; then
    ready=true
    break
  fi
  sleep 1
done
if [[ "$ready" != true ]]; then
  echo 'Vorschau-Server ist nicht bereit.' >&2
  cat "$report_dir/preview-server.log" >&2
  exit 1
fi

# LHCI clears its working .lighthouseci directory before collection. Use a
# temporary CWD so previous desktop/mobile reports on the mount survive.
lhci autorun --config="$config" \
  --upload.target=filesystem --upload.outputDir="$report_dir" \
  --failOnUploadFailure=true
