#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
profile="${1:-desktop}"
if [[ "$#" -gt 1 || ( "$profile" != desktop && "$profile" != mobile && "$profile" != all ) ]]; then
  echo 'Verwendung: ./run-lhci-docker.sh [desktop|mobile|all]' >&2
  exit 2
fi
if ! command -v docker > /dev/null; then
  echo 'Docker fehlt. Docker Engine oder Docker Desktop installieren.' >&2
  exit 127
fi
docker info > /dev/null
mkdir -p "$repo_root/.lighthouseci"
image="${LHCI_IMAGE:-realsync-lhci:local}"
docker build --file "$repo_root/Dockerfile.lighthouse" --tag "$image" "$repo_root"
profiles=("$profile")
[[ "$profile" != all ]] || profiles=(desktop mobile)
for measurement in "${profiles[@]}"; do
  docker run --rm --init --shm-size=1g \
    --user "$(id -u):$(id -g)" \
    --mount "type=bind,source=$repo_root/.lighthouseci,target=/app/.lighthouseci" \
    "$image" "$measurement"
done
