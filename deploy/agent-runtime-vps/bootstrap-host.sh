#!/usr/bin/env bash
# Einmaliges, provider-neutrales Host-Bootstrap für apps/agent-runtime.
#
# Ziel: frischer EU-VPS mit Ubuntu LTS (22.04 oder 24.04) → Zielzustand, den
# .github/workflows/deploy-agent-runtime-vps.yml erwartet:
#   - Docker Engine + Compose-Plugin + Buildx (offizielles Docker-APT-Repo)
#   - eigener Deploy-User (Mitglied der Gruppe docker), SSH nur per Key
#   - Basisverzeichnis /var/www/realsyncdynamicsai-frontend im Besitz des Deploy-Users
#   - Firewall (ufw): eingehend nur 22/tcp und 443/tcp; Runtime-Port 8787 nie öffentlich
#   - optional: Caddy als Reverse Proxy auf 443 → 127.0.0.1:8787
#
# Ausführung als root auf dem neuen Host (nicht im CI):
#   sudo bash bootstrap-host.sh \
#     --deploy-user deploy \
#     --deploy-pubkey-file /root/deploy_key.pub \
#     [--admin-pubkey-file /root/admin_key.pub] \
#     [--runtime-domain runtime.example.de] \
#     [--disable-root-login]
#
# Das Skript enthält keine Secrets und legt keine .env an. Die Runtime-Secrets
# schreibt ausschließlich der Deploy-Workflow (Datei .env, Modus 600).
# Idempotent: erneutes Ausführen ist erlaubt.

set -Eeuo pipefail

DEPLOY_USER="deploy"
DEPLOY_PUBKEY_FILE=""
ADMIN_PUBKEY_FILE=""
RUNTIME_DOMAIN=""
DISABLE_ROOT_LOGIN=0
SSH_PORT=22
BASE_DIR="/var/www/realsyncdynamicsai-frontend"

usage() {
  sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'
}

die() {
  echo "FEHLER: $*" >&2
  exit 1
}

log() {
  echo "==> $*"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --deploy-user) DEPLOY_USER="${2:?}"; shift 2 ;;
    --deploy-pubkey-file) DEPLOY_PUBKEY_FILE="${2:?}"; shift 2 ;;
    --admin-pubkey-file) ADMIN_PUBKEY_FILE="${2:?}"; shift 2 ;;
    --runtime-domain) RUNTIME_DOMAIN="${2:?}"; shift 2 ;;
    --disable-root-login) DISABLE_ROOT_LOGIN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unbekannte Option: $1 (siehe --help)" ;;
  esac
done

# ---------------------------------------------------------------- Vorprüfung
[[ "$(id -u)" -eq 0 ]] || die "als root ausführen"
[[ -r /etc/os-release ]] || die "/etc/os-release fehlt"
# shellcheck disable=SC1091
. /etc/os-release
[[ "${ID:-}" == "ubuntu" ]] || die "nur Ubuntu LTS unterstützt (gefunden: ${ID:-unbekannt})"
case "${VERSION_ID:-}" in
  22.04|24.04) ;;
  *) die "nur Ubuntu 22.04/24.04 LTS geprüft (gefunden: ${VERSION_ID:-unbekannt})" ;;
esac

[[ "$DEPLOY_USER" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || die "ungültiger Deploy-User: $DEPLOY_USER"
[[ "$DEPLOY_USER" != "root" ]] || die "Deploy-User darf nicht root sein"
[[ -n "$DEPLOY_PUBKEY_FILE" ]] || die "--deploy-pubkey-file fehlt"
[[ -r "$DEPLOY_PUBKEY_FILE" ]] || die "Public Key nicht lesbar: $DEPLOY_PUBKEY_FILE"

check_pubkey() {
  local file="$1"
  grep -qE '^(ssh-ed25519|ecdsa-sha2-nistp(256|384|521)|ssh-rsa|sk-ssh-ed25519@openssh.com) ' "$file" \
    || die "$file enthält keinen OpenSSH-Public-Key"
  if grep -q 'PRIVATE KEY' "$file"; then
    die "$file enthält einen privaten Schlüssel; nur den .pub-Teil übergeben"
  fi
}
check_pubkey "$DEPLOY_PUBKEY_FILE"
[[ -z "$ADMIN_PUBKEY_FILE" ]] || { [[ -r "$ADMIN_PUBKEY_FILE" ]] || die "nicht lesbar: $ADMIN_PUBKEY_FILE"; check_pubkey "$ADMIN_PUBKEY_FILE"; }

if [[ -n "$RUNTIME_DOMAIN" ]]; then
  [[ "$RUNTIME_DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$ ]] || die "ungültige Domain: $RUNTIME_DOMAIN"
fi

export DEBIAN_FRONTEND=noninteractive

# ---------------------------------------------------------------- Pakete
log "Systempakete aktualisieren und Basiswerkzeuge installieren"
apt-get update -y
apt-get upgrade -y
apt-get install -y ca-certificates curl gnupg rsync ufw unattended-upgrades

log "Automatische Sicherheitsupdates aktivieren"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF

# ---------------------------------------------------------------- Swap
# Der Image-Build (npm install + tsc) läuft auf dem Host. Bei < 3 GiB RAM und
# ohne Swap legt das Skript 2 GiB Swap an, damit der Build nicht am OOM scheitert.
MEM_KIB="$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)"
if [[ "$MEM_KIB" -lt 3000000 ]] && ! swapon --show --noheadings | grep -q .; then
  log "Wenig RAM (${MEM_KIB} KiB) und kein Swap: lege /swapfile (2 GiB) an"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ---------------------------------------------------------------- Docker
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  log "Docker Engine + Compose-Plugin aus dem offiziellen Docker-APT-Repo installieren"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  ARCH="$(dpkg --print-architecture)"
  echo "deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -y
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
else
  log "Docker und Compose-Plugin bereits vorhanden"
fi
systemctl enable --now docker

log "Docker-Logrotation begrenzen (json-file, 3 x 10 MB)"
if [[ ! -f /etc/docker/daemon.json ]]; then
  cat > /etc/docker/daemon.json <<'EOF'
{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
EOF
  systemctl restart docker
else
  echo "    /etc/docker/daemon.json existiert, unverändert gelassen"
fi

# ---------------------------------------------------------------- Deploy-User
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  log "Deploy-User $DEPLOY_USER anlegen (ohne Passwort, Login nur per Key)"
  adduser --disabled-password --gecos "" "$DEPLOY_USER"
fi
# Hinweis: Mitgliedschaft in "docker" ist faktisch root-äquivalent. Der Workflow
# braucht sie für "docker compose". Der Schlüssel dieses Users ist entsprechend
# zu schützen (nur als GitHub-Secret VPS_SSH_KEY).
usermod -aG docker "$DEPLOY_USER"
passwd -l "$DEPLOY_USER" >/dev/null

install_key() {
  local user="$1" keyfile="$2" home
  home="$(getent passwd "$user" | cut -d: -f6)"
  install -d -m 700 -o "$user" -g "$user" "$home/.ssh"
  touch "$home/.ssh/authorized_keys"
  while IFS= read -r line; do
    [[ -z "$line" || "$line" == \#* ]] && continue
    grep -qxF "$line" "$home/.ssh/authorized_keys" || printf '%s\n' "$line" >> "$home/.ssh/authorized_keys"
  done < "$keyfile"
  chown "$user:$user" "$home/.ssh/authorized_keys"
  chmod 600 "$home/.ssh/authorized_keys"
}
log "Public Key für $DEPLOY_USER hinterlegen"
install_key "$DEPLOY_USER" "$DEPLOY_PUBKEY_FILE"

if [[ -n "$ADMIN_PUBKEY_FILE" ]]; then
  log "Admin-Key zusätzlich für root hinterlegen (Notfallzugang per Key)"
  install -d -m 700 /root/.ssh
  touch /root/.ssh/authorized_keys
  chmod 600 /root/.ssh/authorized_keys
  while IFS= read -r line; do
    [[ -z "$line" || "$line" == \#* ]] && continue
    grep -qxF "$line" /root/.ssh/authorized_keys || printf '%s\n' "$line" >> /root/.ssh/authorized_keys
  done < "$ADMIN_PUBKEY_FILE"
fi

log "Basisverzeichnis $BASE_DIR für den Workflow anlegen"
install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$BASE_DIR"
install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$BASE_DIR/apps" "$BASE_DIR/deploy"

# ---------------------------------------------------------------- SSH härten
log "SSH härten: nur Public-Key-Login"
ROOT_LOGIN="prohibit-password"
[[ "$DISABLE_ROOT_LOGIN" -eq 1 ]] && ROOT_LOGIN="no"
install -d -m 755 /etc/ssh/sshd_config.d
cat > /etc/ssh/sshd_config.d/10-realsync-hardening.conf <<EOF
# Verwaltet durch deploy/agent-runtime-vps/bootstrap-host.sh
PasswordAuthentication no
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PubkeyAuthentication yes
PermitEmptyPasswords no
PermitRootLogin ${ROOT_LOGIN}
X11Forwarding no
MaxAuthTries 3
EOF
if ! grep -qE '^\s*Include\s+/etc/ssh/sshd_config\.d/\*\.conf' /etc/ssh/sshd_config; then
  die "/etc/ssh/sshd_config bindet sshd_config.d nicht ein; Härtung manuell prüfen"
fi
# Ubuntu 24.04 (socket-aktiviertes ssh) legt /run/sshd ggf. erst beim ersten Login an.
install -d -m 755 /run/sshd
sshd -t || die "sshd-Konfiguration ungültig; nichts neu geladen"
systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null || systemctl restart ssh

# ---------------------------------------------------------------- Firewall
log "Firewall: eingehend nur ${SSH_PORT}/tcp und 443/tcp"
ufw --force reset >/dev/null
ufw default deny incoming
ufw default allow outgoing
ufw allow "${SSH_PORT}/tcp" comment 'ssh'
ufw allow 443/tcp comment 'https reverse proxy'
ufw --force enable
# Docker veröffentlichte Ports umgehen ufw. Deshalb bindet
# deploy/agent-runtime-vps/docker-compose.yml 8787 nur an 127.0.0.1 und der
# Workflow schreibt AGENT_RUNTIME_HOST_BIND=127.0.0.1 fest in die .env.

# ---------------------------------------------------------------- Reverse Proxy
if [[ -n "$RUNTIME_DOMAIN" ]]; then
  log "Caddy als Reverse Proxy für ${RUNTIME_DOMAIN} → 127.0.0.1:8787"
  if ! apt-cache show caddy >/dev/null 2>&1; then
    die "Paket caddy im Ubuntu-Archiv nicht verfügbar; Reverse Proxy manuell einrichten (Runbook Abschnitt Reverse Proxy)"
  fi
  apt-get install -y caddy
  cat > /etc/caddy/Caddyfile <<EOF
# Verwaltet durch deploy/agent-runtime-vps/bootstrap-host.sh
{
	# Port 80 bleibt zu: Zertifikat per TLS-ALPN-01 über 443.
	auto_https disable_redirects
}

${RUNTIME_DOMAIN}:443 {
	encode gzip
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options "nosniff"
		-Server
	}
	reverse_proxy 127.0.0.1:8787
}
EOF
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
  systemctl enable caddy
  systemctl reload caddy 2>/dev/null || systemctl restart caddy
else
  log "Kein --runtime-domain: Reverse Proxy nicht eingerichtet (Runtime bleibt host-lokal)"
fi

# ---------------------------------------------------------------- Abschluss
log "Fertig. Prüfwerte für die GitHub-Secrets (keine Geheimnisse):"
echo "    VPS_SSH_USER       = ${DEPLOY_USER}"
echo "    VPS_SSH_PORT       = ${SSH_PORT}"
echo "    VPS_SSH_KNOWN_HOST = Ausgabe von: ssh-keyscan -t ed25519 -p ${SSH_PORT} <HOST>"
echo "                         (Fingerprint gegen folgende Zeile abgleichen)"
for key in /etc/ssh/ssh_host_ed25519_key.pub; do
  [[ -r "$key" ]] && ssh-keygen -lf "$key"
done
echo
echo "    Nächster Schritt: Login als ${DEPLOY_USER} per Key testen, BEVOR diese Sitzung"
echo "    geschlossen wird:  ssh -i <deploy_key> ${DEPLOY_USER}@<HOST> 'docker compose version'"
